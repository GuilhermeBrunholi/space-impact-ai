// Benchmark: compara modelos (redes treinadas) de forma justa.
// A nota do treino não serve para comparar: a régua (o recorde de cada fase) sobe com o treino, cada nave joga uma vez só
// e a sorte pesa. Aqui cada modelo joga as MESMAS N partidas (mesmas sementes, mesmos inimigos), em paralelo nos workers,
// e todos são medidos pela MESMA régua. O resultado traz média, variação e se a diferença entre modelos é real.
// Este arquivo não mexe na tela (a janela está em ai-benchmark.js): dá para testar só com as funções.

const BENCH_SEED_BASE = 1000;       // a partida i de todo modelo usa a semente BENCH_SEED_BASE + i
const BENCH_DEFAULT_GAMES = 30;
const BENCH_MIN_GAMES = 5;
const BENCH_MAX_GAMES = 200;
// Valor crítico (95%, dois lados) da distribuição t de Student, por graus de liberdade. Com amostras pequenas (2 treinos por
// configuração, por exemplo) ele é bem maior que o 1,96 da curva normal: 12,7 com 1 grau de liberdade, 2,05 com 29.
// Usar 1,96 com poucas amostras deixa o intervalo estreito demais e os vereditos confiantes demais.
const T_CRITICAL_95 = [null, 12.706, 4.303, 3.182, 2.776, 2.571, 2.447, 2.365, 2.306, 2.262, 2.228, 2.201, 2.179, 2.160, 2.145,
    2.131, 2.120, 2.110, 2.101, 2.093, 2.086, 2.080, 2.074, 2.069, 2.064, 2.060, 2.056, 2.052, 2.048, 2.045];
function tCritical(degreesOfFreedom) {
    if (degreesOfFreedom < 1) return Infinity;
    if (degreesOfFreedom <= 30) return T_CRITICAL_95[degreesOfFreedom];
    return degreesOfFreedom <= 60 ? 2.0 : degreesOfFreedom <= 120 ? 1.98 : 1.96;
}
const MODEL_LIBRARY_KEY = "ai-model-library";

// ── Modelos guardados ──
// Um modelo é o genoma + tudo o que ele precisava para jogar igual quando foi treinado (tamanho da rede, peso das teclas...).

function expectedGenomeLength(hiddenCount, hiddenLayers) {
    return hiddenCount * (INPUT_COUNT + 1) + (hiddenLayers - 1) * hiddenCount * (hiddenCount + 1) + OUTPUT_COUNT * (hiddenCount + 1);
}

function isValidModel(model) {
    return !!model && Array.isArray(model.genome) && Number.isInteger(model.hiddenCount) && Number.isInteger(model.hiddenLayers)
        && model.genome.length === expectedGenomeLength(model.hiddenCount, model.hiddenLayers)
        && model.genome.every(Number.isFinite);
}

// Um modelo a partir de um genoma, com a configuração atual do painel (peso das teclas, limite, recargas).
// extra: hiddenCount, hiddenLayers (obrigatórios) e o que mais valer guardar (geração, nota do treino, de qual configuração veio...)
function modelFromGenome(name, genome, extra) {
    return {
        id: "m" + Date.now().toString(36) + Math.random().toString(36).slice(2, 6),
        name: name,
        savedAt: new Date().toISOString(),
        genome: [...genome],
        actionWeights: { ...actionWeights },
        pressThreshold: pressThreshold,
        fireCooldown: fireCooldown,
        specialCooldown: specialCooldown,
        ...extra,
    };
}

// O melhor do treino de agora
function modelFromTraining(name) {
    const best = training.bestEver;
    if (!best) return null;
    return modelFromGenome(name, best.genome, {
        hiddenCount: HIDDEN_COUNT,
        hiddenLayers: HIDDEN_LAYERS,
        generation: best.generation,
        trainedFitness: best.fitness,   // a nota que o treino deu (régua do treino: NÃO serve para comparar)
    });
}

function modelConfig(model, seed) {
    return {
        hiddenCount: model.hiddenCount,
        hiddenLayers: model.hiddenLayers,
        actionWeights: { ...model.actionWeights },
        pressThreshold: model.pressThreshold,
        fireCooldown: model.fireCooldown,
        specialCooldown: model.specialCooldown,
        seed: seed,
        enemySeed: seed,   // cada partida sorteia os tempos de tiro dos inimigos de novo (ver rerollEnemyRandomness)
    };
}

function loadModelLibrary() {
    try {
        const list = JSON.parse(localStorage.getItem(MODEL_LIBRARY_KEY));
        return Array.isArray(list) ? list.filter(isValidModel) : [];
    } catch (e) {
        return [];
    }
}

function saveModelLibrary(list) {
    try {
        localStorage.setItem(MODEL_LIBRARY_KEY, JSON.stringify(list));
        return true;
    } catch (e) {
        return false;   // sem armazenamento (ou cheio): o chamador avisa
    }
}

function addModelToLibrary(model) {
    const list = loadModelLibrary();
    list.push(model);
    return saveModelLibrary(list) ? list : null;
}

function removeModelFromLibrary(id) {
    const list = loadModelLibrary().filter(model => model.id !== id);
    saveModelLibrary(list);
    return list;
}

function exportModelLibrary() {
    return JSON.stringify({ version: 1, models: loadModelLibrary() }, null, 1);
}

// Junta os modelos de um arquivo exportado à biblioteca; devolve quantos entraram
function importModelLibrary(text) {
    const data = JSON.parse(text);
    const incoming = (Array.isArray(data) ? data : data.models || []).filter(isValidModel);
    const list = loadModelLibrary();
    const known = new Set(list.map(model => model.id));
    const added = incoming.filter(model => !known.has(model.id));
    if (added.length > 0 && !saveModelLibrary([...list, ...added])) throw new Error("não foi possível guardar (armazenamento cheio?)");
    return added.length;
}

// ── Estatística ──

function mean(values) {
    return values.reduce((sum, value) => sum + value, 0) / values.length;
}

// desvio padrão da amostra (n − 1)
function standardDeviation(values) {
    if (values.length < 2) return 0;
    const m = mean(values);
    return Math.sqrt(values.reduce((sum, value) => sum + (value - m) ** 2, 0) / (values.length - 1));
}

// A régua do teste: o maior número de pontos visto em cada fase, entre TODAS as partidas de TODOS os modelos comparados.
// Como todos usam a mesma régua, as notas da mesma tabela se comparam. Já a nota de uma tabela NÃO se compara com a de outra
// (a régua muda com os modelos): para isso, olhe as colunas que não dependem dela (fases completas, chefe, pontos).
function benchmarkRecords(gamesByModel) {
    return Array.from({ length: LEVEL_COUNT }, (_, level) =>
        Math.max(0, ...gamesByModel.flatMap(games => games.map(game => game.levelScores[level]))));
}

// games: os resultados do evaluateGenome de UM modelo (uma partida = as 8 fases)
function summarizeGames(games, records) {
    const fitness = games.map(game => balancedFitness(game.levelScores, records, game.levelBoss));
    const n = games.length;
    const levels = Array.from({ length: LEVEL_COUNT }, (_, level) => {
        const ends = games.map(game => game.levelEnds[level]);
        const counts = {};
        ends.forEach(reason => { counts[reason] = (counts[reason] || 0) + 1; });
        const deaths = Object.entries(counts).filter(([reason]) => reason !== "cleared").sort((a, b) => b[1] - a[1]);
        return {
            cleared: (counts.cleared || 0) / n,                                  // fração das partidas em que a fase foi vencida
            boss: mean(games.map(game => game.levelBoss[level])),                // progresso médio contra o chefe (0 a 1)
            points: mean(games.map(game => game.levelScores[level])),            // pontos médios
            mainDeath: deaths.length ? deaths[0][0] : null,                      // o que mais encerrou a fase sem vitória
        };
    });
    const cleared = games.map(game => game.levelEnds.filter(reason => reason === "cleared").length);
    return {
        games: n,
        fitness: mean(fitness),
        fitnessStd: standardDeviation(fitness),
        fitnessCi: tCritical(n - 1) * standardDeviation(fitness) / Math.sqrt(n),   // metade da largura do intervalo de 95%
        clearedPerGame: mean(cleared),
        bossPerGame: levels.reduce((sum, level) => sum + level.boss, 0),            // soma dos progressos: 0 a 8
        framesPerGame: mean(games.map(game => game.frames)),
        levels: levels,
    };
}

// Compara cada modelo com o melhor: a diferença só conta se for maior que a incerteza das duas médias
function rankModels(summaries) {
    const order = summaries.map((summary, index) => ({ summary, index })).sort((a, b) => b.summary.fitness - a.summary.fitness);
    const best = order[0].summary;
    const bestError = best.fitnessStd / Math.sqrt(best.games);
    return order.map(({ summary, index }, position) => {
        const error = summary.fitnessStd / Math.sqrt(summary.games);
        const gap = best.fitness - summary.fitness;
        const noise = Math.sqrt(bestError ** 2 + error ** 2);
        let verdict = "melhor";
        if (position > 0) verdict = gap > tCritical(Math.min(best.games, summary.games) - 1) * noise ? "pior" : "empata com o melhor";
        return { index, position: position + 1, verdict, gap };
    });
}

// ── Execução ──

// Joga `games` partidas de cada modelo nos workers e devolve { summaries, ranking, records }.
// onProgress(feitas, total); shouldStop() cancela (as que já estão num worker terminam).
async function runBenchmark(models, games, onProgress, shouldStop) {
    if (!parallelSupported()) throw new Error("este navegador não tem Web Workers");
    const pool = await getEvaluationPool();
    const total = models.length * games;
    let finished = 0;
    const results = models.map(() => new Array(games).fill(null));

    const jobs = [];
    // intercala os modelos (partida 0 de todos, partida 1 de todos...): se parar no meio, todos têm o mesmo número de partidas
    for (let i = 0; i < games; i++) {
        models.forEach((model, m) => {
            jobs.push(pool.evaluate(model.genome, modelConfig(model, BENCH_SEED_BASE + i)).then(result => {
                if (result === null) return;
                results[m][i] = result;
                onProgress && onProgress(++finished, total);
            }));
        });
    }
    const stopTimer = setInterval(() => { if (shouldStop && shouldStop()) pool.cancelQueued(); }, 200);
    try {
        await Promise.all(jobs);
    } finally {
        clearInterval(stopTimer);
    }

    // só vale o que todos os modelos terminaram: corta no menor número de partidas completas
    const complete = Math.min(...results.map(list => { const firstGap = list.indexOf(null); return firstGap === -1 ? list.length : firstGap; }));
    if (complete < 2) return null;
    const gamesByModel = results.map(list => list.slice(0, complete));
    const records = benchmarkRecords(gamesByModel);
    const summaries = gamesByModel.map(list => summarizeGames(list, records));
    return { models, games: complete, summaries, ranking: rankModels(summaries), records };
}
