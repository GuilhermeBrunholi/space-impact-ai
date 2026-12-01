// Treino em paralelo: várias naves da mesma geração são avaliadas ao mesmo tempo, cada uma num Web Worker.
// Cada nave joga as 8 fases sozinha e só as notas voltam para a página (training-eval.js dentro do training-worker.js);
// no fim da geração a página faz o mesmo de sempre (endGeneration, em training.js). A tela mostra a melhor nave jogando.

const PARALLEL_MAX_WORKERS = 8;
const PARALLEL_FPS_WINDOW_MS = 5000;   // o "frames/s" é a média dos últimos 5 s (as naves terminam aos poucos)

function parallelSupported() {
    return typeof Worker !== "undefined";
}

// um núcleo fica livre para a página (tela, painel, gráficos)
function parallelWorkerCount() {
    const cores = navigator.hardwareConcurrency || 4;
    return Math.max(1, Math.min(PARALLEL_MAX_WORKERS, cores - 1));
}

// ── Pool: uma fila de naves e N workers que a esvaziam ──

class EvaluationPool {
    constructor(size) {
        this.size = size;
        this.slots = [];      // { worker, task }: task = a nave que o worker está avaliando agora (null = livre)
        this.queue = [];      // naves esperando um worker livre
        this.nextId = 1;
        this.ready = null;
    }

    start() {
        if (this.ready) return this.ready;
        this.ready = new Promise((resolve, reject) => {
            let pending = this.size;
            const timer = setTimeout(() => reject(new Error("os workers não ficaram prontos em 20 s")), 20000);
            for (let i = 0; i < this.size; i++) {
                const slot = { worker: new Worker("training-worker.js"), task: null };
                this.slots.push(slot);
                slot.worker.onmessage = event => {
                    const message = event.data;
                    if (message.fatal) return reject(new Error(message.fatal));
                    if (message.ready) {
                        if (--pending === 0) { clearTimeout(timer); resolve(this); }
                        return;
                    }
                    this.finish(slot, message);
                };
                slot.worker.onerror = event => {
                    const error = new Error(event.message || "erro no worker de treino");
                    reject(error);
                    this.fail(error);
                };
            }
        });
        return this.ready;
    }

    // devolve uma Promise com o resultado da nave (ou null, se a espera foi cancelada)
    evaluate(genome, config) {
        return new Promise((resolve, reject) => {
            this.queue.push({ id: this.nextId++, genome, config, resolve, reject });
            this.dispatch();
        });
    }

    dispatch() {
        for (const slot of this.slots) {
            if (this.queue.length === 0) return;
            if (slot.task) continue;
            slot.task = this.queue.shift();
            slot.worker.postMessage({ id: slot.task.id, genome: slot.task.genome, config: slot.task.config });
        }
    }

    finish(slot, message) {
        const task = slot.task;
        slot.task = null;
        if (task) {
            if (message.error) task.reject(new Error(message.error));
            else task.resolve(message.result);
        }
        this.dispatch();
    }

    // quem ainda não saiu da fila é descartado (resolve com null); quem já está num worker termina
    cancelQueued() {
        this.queue.splice(0).forEach(task => task.resolve(null));
    }

    fail(error) {
        this.queue.splice(0).forEach(task => task.reject(error));
        this.slots.forEach(slot => { if (slot.task) { slot.task.reject(error); slot.task = null; } });
    }

    stop() {
        this.slots.forEach(slot => slot.worker.terminate());
        this.slots = [];
    }
}

let evaluationPool = null;

function getEvaluationPool() {
    if (!evaluationPool) evaluationPool = new EvaluationPool(parallelWorkerCount());
    return evaluationPool.start().then(() => evaluationPool, error => {
        // um worker que não subiu não tem volta: descarta o pool para a próxima tentativa começar do zero
        evaluationPool.stop();
        evaluationPool = null;
        throw error;
    });
}

// ── Frames por segundo (média móvel) ──

let parallelFrameLog = [];   // [{ time, frames }] dos últimos PARALLEL_FPS_WINDOW_MS
let parallelStartedAt = 0;

function logParallelFrames(frames) {
    parallelFrameLog.push({ time: performance.now(), frames: frames });
    updateParallelFps();
}

function updateParallelFps() {
    const now = performance.now();
    parallelFrameLog = parallelFrameLog.filter(entry => now - entry.time <= PARALLEL_FPS_WINDOW_MS);
    const window = Math.min(PARALLEL_FPS_WINDOW_MS, now - parallelStartedAt);
    const total = parallelFrameLog.reduce((sum, entry) => sum + entry.frames, 0);
    trainingFramesPerSecond = window > 0 ? Math.round(total * 1000 / window) : 0;
}

// ── O treino ──

function useChampionOnScreen() {
    const source = training.bestEver || (training.population && training.population[0]);
    if (source) network = genomeToNetwork(source.genome);
}

function applyEvaluation(individual, result) {
    individual.levelScores = result.levelScores;
    individual.levelEnds = result.levelEnds;
    individual.levelBoss = result.levelBoss;
    individual.points = result.levelScores.reduce((a, b) => a + b, 0);
    individual.evaluated = true;
    Object.entries(result.actionFrames).forEach(([key, count]) => {
        training.actionFrames[key] = (training.actionFrames[key] || 0) + count;
    });
    training.actionTotal += result.actionTotal;
}

async function runParallelTraining() {
    training.parallelRunning = true;
    parallelStartedAt = performance.now();
    parallelFrameLog = [];
    const fpsTimer = setInterval(updateParallelFps, 500);   // sem naves terminando, o número cai sozinho
    try {
        const pool = await getEvaluationPool();
        resetGame(startLevel);
        useChampionOnScreen();

        while (training.active && training.parallel) {
            const epoch = training.epoch;
            const population = training.population;
            const config = currentEvaluationConfig();
            const started = performance.now();
            const base = training.generationMs;
            let finished = population.filter(individual => individual.evaluated).length;
            training.index = finished;

            const jobs = population.filter(individual => !individual.evaluated).map(individual =>
                pool.evaluate(individual.genome, config).then(result => {
                    // cancelado, ou a rede mudou de tamanho / o treino foi zerado enquanto a nave jogava: descarta
                    if (result === null || epoch !== training.epoch || population !== training.population) return;
                    applyEvaluation(individual, result);
                    training.index = ++finished;
                    training.generationMs = base + performance.now() - started;
                    logParallelFrames(result.frames);
                }));
            await Promise.all(jobs);

            if (!training.active) break;
            if (epoch !== training.epoch || population !== training.population) continue;   // recomeça a geração
            if (population.every(individual => individual.evaluated)) {
                endGeneration();
                useChampionOnScreen();
            }
        }
    } catch (error) {
        console.error("Treino em paralelo falhou:", error);
        training.parallel = false;
        const message = document.getElementById("ai-train-message");
        if (message) message.textContent = "Os workers falharam (" + (error.message || error).toString().split("\n")[0] + "). Voltando ao treino em sequência.";
        if (training.active) {
            training.population.forEach(individual => { delete individual.evaluated; });
            training.index = 0;
            loadIndividual();
        }
    } finally {
        clearInterval(fpsTimer);
        training.parallelRunning = false;
    }
}

function startParallelTraining() {
    if (training.parallelRunning) return;
    runParallelTraining();
}

// Pausar: as naves que ainda esperam na fila saem; as que já estão num worker terminam e a nota delas fica guardada
function cancelParallelTraining() {
    if (evaluationPool) evaluationPool.cancelQueued();
}

// Na tela: a melhor nave jogando (o treino em si acontece nos workers). Cada vez que perde uma vida, passa à próxima fase.
function runParallelDisplayFrame() {
    if (gameOver || lives < 4) resetGame(currentLevel.number % LEVEL_COUNT + 1);
    aiStep();
}
