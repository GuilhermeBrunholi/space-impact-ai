// Experimento: treina cada configuração pronta (TRAINING_PRESETS) do zero, pelo mesmo número de gerações e mais de uma vez,
// guarda o melhor modelo de cada treino e roda o benchmark entre todos. É o roteiro para responder "qual configuração é melhor?".
//
// Roda ISOLADO do treino ao vivo: tem população, recordes e semente próprios, e NÃO usa training, resetTraining() nem
// applyTrainingPreset() (que apagaria o training.json). A única coisa que ele toca de fora são as variáveis globais da rede
// (HIDDEN_*, POPULATION_SIZE, mutação), e só por um instante, dentro de withPreset(), restauradas no fim.
// As naves são avaliadas nos workers (training-pool.js); a evolução (nextGeneration) é a mesma do treino.

const EXPERIMENT_SEED_BASE = 5000;
const EXPERIMENT_DEFAULT_GENERATIONS = 30;
const EXPERIMENT_DEFAULT_REPS = 2;
const EXPERIMENT_MIN_GENERATIONS = 2;
const EXPERIMENT_MAX_GENERATIONS = 500;
const EXPERIMENT_MAX_REPS = 10;

// Roda fn com a rede, a população e a mutação da configuração, e com o Math.random do experimento (semente), e restaura tudo
function withPreset(preset, random, fn) {
    const saved = {
        layers: HIDDEN_LAYERS, count: HIDDEN_COUNT, population: POPULATION_SIZE,
        rate: mutationRate, strength: mutationStrength, random: Math.random,
    };
    HIDDEN_LAYERS = preset.layers;
    HIDDEN_COUNT = preset.hidden;
    POPULATION_SIZE = preset.population;
    mutationRate = preset.mutationRate;
    mutationStrength = preset.mutationStrength;
    Math.random = random;
    try {
        return fn();
    } finally {
        HIDDEN_LAYERS = saved.layers;
        HIDDEN_COUNT = saved.count;
        POPULATION_SIZE = saved.population;
        mutationRate = saved.rate;
        mutationStrength = saved.strength;
        Math.random = saved.random;
    }
}

// Variantes do treino, para testar o que tira a evolução da estratégia fixa (ver docs/14). Todas medem o resultado pelo benchmark
// normal; elas só mudam COMO o treino do experimento evolui.
//   mutationRate / mutationStrength: substituem os da configuração (mais exploração)
//   immigrants: fração da população (fora as elites) trocada por redes aleatórias a cada geração
//   shaping: { strength, fullAt }: a nota de cada fase é multiplicada por 1 − strength × (1 − min(1, variedade ÷ fullAt)),
//            onde variedade é a variedade de movimento da fase (movementVariety): castiga segurar as mesmas teclas o tempo todo
const EXPERIMENT_VARIANTS = [
    { id: "base", name: "" },
    { id: "mut", name: "Mutação maior", mutationRate: 0.2, mutationStrength: 0.8 },
    { id: "imig", name: "Imigrantes 20%", immigrants: 0.2 },
    { id: "mov", name: "Penaliza movimento fixo", shaping: { strength: 0.5, fullAt: 0.15 } },
];

// A mesma nota do treino (balancedFitness), com a penalidade da variante, se houver
function shapedFitness(levelScores, records, levelBoss, levelMoves, shaping) {
    if (!shaping) return balancedFitness(levelScores, records, levelBoss);
    return levelScores.reduce((sum, score, level) => {
        const points = Math.min(1, score / levelReference(level, records));
        const value = POINTS_SHARE * points + (1 - POINTS_SHARE) * (levelBoss[level] || 0);
        const variety = Math.min(1, ((levelMoves && levelMoves[level]) || 0) / shaping.fullAt);
        return sum + value * (1 - shaping.strength * (1 - variety));
    }, 0);
}

// Um treino do zero: `generations` gerações da configuração `preset`. Devolve o melhor genoma, ou null se cancelado.
// onGeneration({ generation, generations, best }) a cada geração; shouldStop() cancela.
async function trainExperimentRun(basePreset, generations, runSeed, onGeneration, shouldStop, variant = EXPERIMENT_VARIANTS[0]) {
    const preset = { ...basePreset, mutationRate: variant.mutationRate ?? basePreset.mutationRate, mutationStrength: variant.mutationStrength ?? basePreset.mutationStrength };
    const pool = await getEvaluationPool();
    const random = seededRandom(runSeed);
    const startedAt = performance.now();
    const baseConfig = {
        ...currentEvaluationConfig(),
        hiddenCount: preset.hidden,
        hiddenLayers: preset.layers,
    };

    let population = withPreset(preset, random, () => createPopulation());
    const levelRecords = [];   // a régua do treino: o maior número de pontos já visto em cada fase (sobe sozinha, como no treino)
    let best = null;

    for (let generation = 1; generation <= generations; generation++) {
        if (shouldStop()) return null;
        const results = await Promise.all(population.map((individual, i) =>
            // semente por nave: o treino todo é reproduzível (mesma semente = mesmo resultado, em qualquer worker)
            pool.evaluate(individual.genome, { ...baseConfig, seed: (runSeed * 7919 + generation * 104729 + i * 31) >>> 0 })));
        if (results.some(result => result === null) || shouldStop()) return null;

        // o mesmo que endGeneration() faz: os recordes sobem e todas as naves são medidas pelos mesmos recordes
        for (let level = 0; level < LEVEL_COUNT; level++) {
            levelRecords[level] = Math.max(levelRecords[level] || 0, ...results.map(result => result.levelScores[level]));
        }
        population.forEach((individual, i) => {
            individual.levelScores = results[i].levelScores;
            individual.levelBoss = results[i].levelBoss;
            individual.levelMoves = results[i].levelMoves;
            individual.fitness = shapedFitness(individual.levelScores, levelRecords, individual.levelBoss, individual.levelMoves, variant.shaping);
        });
        const champion = population.reduce((a, b) => (b.fitness > a.fitness ? b : a));
        if (best) best.fitness = shapedFitness(best.levelScores, levelRecords, best.levelBoss, best.levelMoves, variant.shaping);   // a melhor também é medida de novo
        if (best === null || champion.fitness > best.fitness) {
            best = { genome: [...champion.genome], fitness: champion.fitness, generation: generation, levelScores: champion.levelScores, levelBoss: champion.levelBoss, levelMoves: champion.levelMoves };
        }
        onGeneration && onGeneration({ generation, generations, best: champion.fitness });
        if (generation < generations) {
            population = withPreset(preset, random, () => nextGeneration(population));
            if (variant.immigrants) {
                // as elites (as primeiras da lista) ficam; o fim da lista dá lugar a redes novas
                const count = Math.round(variant.immigrants * population.length);
                const fresh = withPreset(preset, random, () => createPopulation());
                for (let i = 0; i < count; i++) population[population.length - 1 - i] = fresh[i];
            }
        }
    }
    return { ...best, seconds: (performance.now() - startedAt) / 1000 };
}

// plan: { presets: [preset...], generations, reps }. Treina todas as configurações `reps` vezes (a rodada 1 de todas, depois a 2...)
// e guarda cada modelo na biblioteca assim que o treino termina (um cancelamento não perde o que já ficou pronto).
// onProgress({ run, runs, preset, rep, generation, generations }); devolve os modelos treinados.
async function runExperimentTraining(plan, onProgress, shouldStop) {
    const runs = plan.presets.length * plan.reps;
    const models = [];
    let run = 0;
    for (let rep = 1; rep <= plan.reps; rep++) {
        for (const preset of plan.presets) {
            run++;
            const runSeed = EXPERIMENT_SEED_BASE + rep * 100 + plan.presets.indexOf(preset);
            const variant = plan.variant || EXPERIMENT_VARIANTS[0];
            const result = await trainExperimentRun(preset, plan.generations, runSeed,
                info => onProgress && onProgress({ run, runs, preset, rep, variant, ...info }), shouldStop, variant);
            if (result === null) return { models, cancelled: true };
            const label = variant.name ? `${variant.name} · ${preset.name}` : preset.name;
            const model = modelFromGenome(`${label} · treino ${rep}/${plan.reps}`, result.genome, {
                hiddenCount: preset.hidden,
                hiddenLayers: preset.layers,
                generation: result.generation,
                trainedFitness: result.fitness,
                presetId: variant.id + "|" + preset.id,
                presetName: label,
                variantId: variant.id,
                rep: rep,
                trainedGenerations: plan.generations,
                trainSeconds: result.seconds,
            });
            addModelToLibrary(model);
            models.push(model);
        }
    }
    return { models, cancelled: false };
}

// Agrupa os modelos de um experimento por configuração. Com 2 ou mais treinos por configuração, a variação ENTRE os treinos
// (que é a que importa para escolher uma configuração) vira o intervalo; com 1 treino só, não dá para separar sorte de configuração.
function summarizeByPreset(models, summaries) {
    const groups = [];
    models.forEach((model, i) => {
        if (!model.presetId) return;
        let group = groups.find(entry => entry.presetId === model.presetId);
        if (!group) { group = { presetId: model.presetId, name: model.presetName, hiddenLayers: model.hiddenLayers, hiddenCount: model.hiddenCount, fitness: [], cleared: [], boss: [], seconds: [] }; groups.push(group); }
        group.fitness.push(summaries[i].fitness);
        group.cleared.push(summaries[i].clearedPerGame);
        group.boss.push(summaries[i].bossPerGame);
        group.seconds.push(model.trainSeconds || 0);
    });
    groups.forEach(group => {
        group.treinos = group.fitness.length;
        group.mean = mean(group.fitness);
        group.std = standardDeviation(group.fitness);
        group.error = group.treinos > 1 ? group.std / Math.sqrt(group.treinos) : null;
        group.ci = group.error === null ? null : tCritical(group.treinos - 1) * group.error;   // metade do intervalo de 95% (t de Student)
        group.clearedMean = mean(group.cleared);
        group.bossMean = mean(group.boss);
        group.secondsMean = mean(group.seconds);
    });
    groups.sort((a, b) => b.mean - a.mean);
    const top = groups[0];
    groups.forEach((group, position) => {
        if (position === 0) group.verdict = "melhor";
        else if (group.error === null || top.error === null) group.verdict = "sem como separar (1 treino)";
        else group.verdict = top.mean - group.mean > tCritical(Math.min(top.treinos, group.treinos) - 1) * Math.sqrt(top.error ** 2 + group.error ** 2) ? "pior" : "empata com o melhor";
    });
    return groups;
}
