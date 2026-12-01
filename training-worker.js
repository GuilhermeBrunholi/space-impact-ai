// Worker de treino: avalia naves em uma thread própria, sem tela.
// O jogo (game.js) foi escrito para uma página: ele procura canvas, botões e imagens no document. Aqui não existe
// document, então criamos um "DOM de mentira" só com o que o jogo toca no carregamento. Nada disso desenha de verdade:
// o contexto do canvas aceita qualquer chamada e não faz nada, o que é exatamente o "treino sem desenhar".
// O jogo, a rede, o treino e a IA são os MESMOS arquivos da página (importScripts); só o document é falso.

self.window = self;
self.IS_TRAINING_WORKER = true;   // o training.js não carrega o treino salvo aqui

// contexto de canvas que ignora todo método de desenho; propriedades (fillStyle, font...) só guardam o valor
const stubContext = new Proxy({}, {
    get(target, name) { return name in target ? target[name] : () => {}; },
    set(target, name, value) { target[name] = value; return true; },
});

function stubElement() {
    return {
        style: {},
        width: 0,
        height: 0,
        offsetHeight: 480,
        innerHTML: "",
        getContext: () => stubContext,
        addEventListener() {},
        removeEventListener() {},
    };
}

const stubElements = {};
self.document = {
    getElementById: id => stubElements[id] || (stubElements[id] = stubElement()),
    location: { reload() {} },
};

// as imagens (sprites) só são desenhadas, nunca lidas: basta existir a classe
self.Image = class { set src(value) {} };
self.HTMLImageElement = self.Image;
self.requestAnimationFrame = () => 0;   // o jogo e a IA pedem o próximo quadro: aqui não há quadros

try {
    importScripts("training-eval.js");   // só define funções: traz o seededRandom para o carregamento abaixo
    // semente fixa só durante o carregamento: os inimigos sorteiam seus intervalos de tiro aqui (ver training-eval.js)
    const randomBeforeLoad = Math.random;
    Math.random = seededRandom(WORKER_LOAD_SEED);
    try {
        importScripts("game.js", "brain-nn.js", "evolution.js", "training.js", "ai.js");
    } finally {
        Math.random = randomBeforeLoad;
    }
} catch (error) {
    self.postMessage({ fatal: String(error && error.stack || error) });
    throw error;
}

self.onmessage = event => {
    const { id, genome, config, op } = event.data;
    try {
        if (op === "signature") return self.postMessage({ id: id, result: enemyRandomnessSignature() });
        self.postMessage({ id: id, result: evaluateGenome(genome, config) });
    } catch (error) {
        self.postMessage({ id: id, error: String(error && error.stack || error) });
    }
};

self.postMessage({ ready: true });
