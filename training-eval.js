// Avaliação de UMA nave, do começo ao fim, sem depender da tela: joga as 8 fases e devolve as notas.
// É a mesma conta do laço do treino (runTrainingFrame + finishLevel, em training.js), mas sem estado de população:
// por isso pode rodar dentro de um Web Worker (training-worker.js), várias naves ao mesmo tempo.
// Também é carregado na página, para comparar o resultado do worker com o da página (mesma semente = mesma nota).

// Gerador pseudoaleatório com semente (mulberry32): o jogo sorteia coisas com Math.random, e com a mesma semente
// a mesma nave joga sempre a mesma partida. Serve para conferir que o worker calcula igual à página.
function seededRandom(seed) {
    let state = seed >>> 0;
    return function () {
        state = (state + 0x6D2B79F5) >>> 0;
        let t = state;
        t = Math.imul(t ^ (t >>> 15), t | 1);
        t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
        return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
}

// O jogo sorteia com Math.random no CARREGAMENTO: o intervalo de tiro de cada inimigo (fireInteval), o intervalo da
// animação (spriteInterval) e o item que cada power-up dá (randomize/powerup). Esses valores ficam guardados na cópia
// "intacta" das ondas (pristineWaves) e valem para a sessão inteira. Os workers carregam com uma semente fixa, então
// todos jogam contra exatamente os mesmos inimigos: sem isso, a nota de uma nave dependeria de qual worker a avaliou.
const WORKER_LOAD_SEED = 20240601;
const RANDOM_ENEMY_FIELDS = ["spriteInterval", "fireInteval", "randomize", "powerup"];

// os valores sorteados de todas as ondas, na ordem das fases e das ondas
function enemyRandomnessSignature() {
    return pristineWaves.map(level => level.map(wave => wave.map(enemy =>
        Object.fromEntries(RANDOM_ENEMY_FIELDS.filter(field => field in enemy).map(field => [field, enemy[field]])))));
}

// copia esses valores para a página (usado só no teste de equivalência: faz a página enfrentar os mesmos inimigos do worker)
function applyEnemyRandomness(signature) {
    signature.forEach((level, l) => level.forEach((wave, w) => wave.forEach((values, e) => {
        Object.assign(pristineWaves[l][w][e], values);
    })));
    restoreEnemies();
}

// Sorteia de novo, a partir de uma semente, o que muda o jogo de verdade: quando cada inimigo atira (fireInteval) e o item
// de cada power-up. Serve ao benchmark: cada partida enfrenta inimigos com tempos de tiro diferentes (como em sessões
// diferentes do jogo original), e o resultado mostra se o modelo aguenta a variação, não só um conjunto fixo.
// (spriteInterval só muda a animação; fica como está.) Vale só até o fim da avaliação: evaluateGenome restaura os valores.
function rerollEnemyRandomness(seed) {
    const random = seededRandom((seed ^ 0x9E3779B9) >>> 0);
    pristineWaves.forEach(level => level.forEach(wave => wave.forEach(enemy => {
        if ("fireInteval" in enemy) enemy.fireInteval = Math.floor(random() * 2000) + 1000;
        if ("randomize" in enemy) {
            enemy.randomize = random();
            enemy.powerup = enemy.randomize < 0.25 ? "life" : enemy.randomize < 0.5 ? "missile" : enemy.randomize < 0.75 ? "laser" : "wall";
        }
    })));
}

// Variedade de movimento de uma fase, de 0 a 1: para cada tecla de movimento, quão perto de "metade do tempo apertada" ela ficou
// (sempre apertada ou sempre solta = 0; apertada em metade dos frames = 1), e a média das 4. Uma nave que segura cima e
// esquerda o tempo todo tem variedade ~0; uma que desvia, aperta e solta as teclas, bem mais. Usada só para medir/penalizar a
// "estratégia fixa" (experiment.js); o jogo e o treino ao vivo não dependem dela.
const MOVE_KEYS = ["up", "down", "left", "right"];
function movementVariety(moves, frames) {
    if (frames === 0) return 0;
    return MOVE_KEYS.reduce((sum, key) => sum + 2 * Math.min(moves[key] / frames, 1 - moves[key] / frames), 0) / MOVE_KEYS.length;
}

// Tudo o que a rede e o jogo leem do painel e que a nave precisa para jogar igual à da página
function currentEvaluationConfig() {
    return {
        hiddenCount: HIDDEN_COUNT,
        hiddenLayers: HIDDEN_LAYERS,
        actionWeights: { ...actionWeights },
        pressThreshold: pressThreshold,
        fireCooldown: fireCooldown,
        specialCooldown: specialCooldown,
    };
}

// config: o que currentEvaluationConfig() devolve (+ seed, opcional, para o teste de equivalência)
function evaluateGenome(genome, config) {
    const originalRandom = Math.random;
    if (config.seed !== undefined) Math.random = seededRandom(config.seed);
    // config.enemySeed (só o benchmark usa): esta partida sorteia os tempos de tiro dos inimigos com essa semente
    const originalEnemies = config.enemySeed !== undefined ? enemyRandomnessSignature() : null;
    if (originalEnemies) rerollEnemyRandomness(config.enemySeed);
    try {
        HIDDEN_COUNT = config.hiddenCount;
        HIDDEN_LAYERS = config.hiddenLayers;
        Object.assign(actionWeights, config.actionWeights);
        pressThreshold = config.pressThreshold;
        fireCooldown = config.fireCooldown;
        specialCooldown = config.specialCooldown;
        brainMode = "nn";
        network = genomeToNetwork(genome);

        // o tempo de recarga dos tiros conta em frames desde o último tiro: cada nave começa sem recarga pendente
        aiFrame = 0;
        lastFireFrame = -Infinity;
        lastSpecialFrame = -Infinity;
        // as teclas que a nave anterior deixou apertadas moveriam esta no primeiro frame: cada nave começa com tudo solto
        Object.values(keys).forEach(key => { key.pressed = false; });

        const result = { levelScores: [], levelEnds: [], levelBoss: [], levelMoves: [], actionFrames: {}, actionTotal: 0, frames: 0 };
        for (let level = 1; level <= LEVEL_COUNT; level++) {
            resetGame(level);
            training.episodeFrames = 0;
            training.bossMaxHp = 0;
            training.bossHp = 0;
            training.startLives = lives;
            lastDeathCause = null;

            const moves = { up: 0, down: 0, left: 0, right: 0 };
            let levelFrames = 0;

            // mesma ordem do treino: o jogo avança um frame, depois a rede decide as teclas do próximo
            do {
                currentLevel.update(FRAME_MS);
                const action = aiStep();
                ACTION_KEYS.forEach(key => {
                    if (action[key]) result.actionFrames[key] = (result.actionFrames[key] || 0) + 1;
                });
                result.actionTotal++;
                MOVE_KEYS.forEach(key => { if (action[key]) moves[key]++; });
                levelFrames++;
                trackBoss();
                training.episodeFrames++;
                result.frames++;
            } while (!levelOver());

            result.levelMoves.push(movementVariety(moves, levelFrames));
            result.levelScores.push(levelFitness());
            result.levelEnds.push(levelEndReason());
            result.levelBoss.push(bossProgress());
        }
        return result;
    } finally {
        Math.random = originalRandom;
        if (originalEnemies) applyEnemyRandomness(originalEnemies);   // o treino seguinte volta a ver os inimigos de sempre
    }
}
