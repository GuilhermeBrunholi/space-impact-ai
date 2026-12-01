// Telemetria do treino: mostra como a evolução está indo, geração a geração.
// A geração em andamento fica embaixo do jogo; os gráficos ficam na coluna ao lado (ou embaixo, em telas estreitas).

const END_LABELS = {
    cleared: "venceu o chefe",
    timeout: "tempo esgotado",
    terrain: "terreno",
    enemy: "inimigo",
    boss: "chefe",
    shot: "tiro",
};
const ACTION_LABELS = { up: "↑ cima", down: "↓ baixo", left: "← esquerda", right: "→ direita", fire: "tiro", special: "especial" };

let telemetryColors = null;
let staticChartsKey = "";   // os gráficos de gerações só são redesenhados quando algo muda
const tfLoss = { epochs: [], total: 0 };   // treino por imitação: { loss, valLoss } de cada epoch e o total de epochs
let tfLossKey = "";         // o gráfico de loss também só é redesenhado quando algo muda

function createTelemetry() {
    // embaixo do jogo: o que está acontecendo agora
    const progress = document.createElement("article");
    progress.className = "tl-card tl-nn-only";
    progress.id = "tl-progress";
    progress.innerHTML = `
        <h4>TREINO · GERAÇÃO EM ANDAMENTO</h4>
        <div class="tl-numbers">
            <div title="geração"><span>ger.</span><strong id="tl-generation">-</strong></div>
            <div title="nave da geração"><span>nave</span><strong id="tl-ship">-</strong></div>
            <div><span>fase</span><strong id="tl-level">-</strong></div>
            <div title="nota atual da nave"><span>nota</span><strong id="tl-fitness">-</strong></div>
            <div title="frames por segundo"><span>fps</span><strong id="tl-fps">-</strong></div>
            <div title="tempo desta geração"><span>tempo</span><strong id="tl-elapsed">-</strong></div>
            <div title="tempo que falta para a geração acabar"><span>falta</span><strong id="tl-eta">-</strong></div>
        </div>
        <div class="tl-ships" id="tl-ships" aria-label="Naves da geração"></div>
        <div class="tl-columns">
            <div>
                <p class="tl-note">Pontos por fase (borda = fim):</p>
                <div class="tl-levels" id="tl-levels">
                    ${Array.from({ length: LEVEL_COUNT }, (_, i) => `<div><span>fase ${i + 1}</span><strong>-</strong><small>chefe -</small></div>`).join("")}
                </div>
            </div>
            <div>
                <p class="tl-note">Teclas (% dos frames):</p>
                <div id="tl-actions"></div>
            </div>
        </div>`;
    document.getElementById("game").after(progress);

    // na coluna ao lado: a rede e os gráficos das gerações
    const telemetry = document.getElementById("ai-side-column");
    telemetry.innerHTML = `
        <article class="tl-card tl-nn-only">
            <h4>REDE NEURAL AO VIVO</h4>
            <canvas id="tl-network" class="tl-canvas tall" aria-label="Diagrama da rede neural com os valores atuais"></canvas>
            <p class="tl-note"><span class="tl-key" style="background:var(--lcd)"></span>peso positivo
                <span class="tl-key" style="background:var(--bad)"></span>peso negativo · linha grossa = peso forte ·
                bolinha clara = valor alto · <span class="tl-key" style="background:var(--hot)"></span>tecla apertada</p>
        </article>
        <article class="tl-card tl-evo tl-nn-only">
            <h4 title="Cada fase vale até 1: metade é pontos da fase ÷ recorde da fase, metade é o progresso contra o chefe (0,3 por chegar nele, até 0,95 tirando vida, 1 ao matá-lo). Quando um recorde sobe, a régua fica mais exigente e a nota pode cair.">EVOLUÇÃO DA NOTA (0 A 8)</h4>
            <canvas id="tl-evolution" class="tl-canvas" aria-label="Melhor nota e média por geração"></canvas>
            <p class="tl-note"><span class="tl-key" style="background:var(--lcd)"></span>melhor
                <span class="tl-key" style="background:var(--panel-muted)"></span>média · cada fase vale até 1 (passe o mouse no título)</p>
        </article>`;

    // embaixo da geração em andamento: como cada fase terminou na última geração
    const ends = document.createElement("article");
    ends.className = "tl-card tl-ends-card tl-nn-only";
    ends.innerHTML = `
        <h4>COMO AS FASES TERMINARAM (O QUE MATOU)</h4>
        <canvas id="tl-ends" class="tl-canvas" aria-label="Como cada fase terminou na última geração"></canvas>
        <p class="tl-note" id="tl-ends-legend"></p>`;
    progress.after(ends);
    createDqnTelemetry();   // dqn-telemetry.js: os cards que só aparecem no modo Deep Q-Learning

    // no painel, junto do treino por imitação: fica dentro da seção do modo TF, então só aparece nesse modo
    const tfCard = document.createElement("article");
    tfCard.className = "tl-card";
    tfCard.innerHTML = `
        <h4 title="Loss é o erro da rede: quanto menor, mais ela acerta as teclas que você apertou. A validação usa 20% dos frames que a rede não vê no treino.">ERRO POR EPOCH (LOSS)</h4>
        <div class="tl-numbers tl-tf-numbers">
            <div><span>epoch</span><strong id="tl-tf-epoch">-</strong></div>
            <div><span>loss</span><strong id="tl-tf-loss">-</strong></div>
            <div><span>val_loss</span><strong id="tl-tf-val-loss">-</strong></div>
        </div>
        <canvas id="tl-tf-chart" class="tl-canvas" aria-label="Loss de treino e de validação por epoch"></canvas>
        <p class="tl-note"><span class="tl-key" style="background:var(--lcd)"></span>loss (treino)
            <span class="tl-key" style="background:var(--hot)"></span>val_loss (validação)</p>`;
    document.getElementById("ai-tf-status").after(tfCard);

    progress.querySelector("#tl-actions").innerHTML = ACTION_KEYS.map(key => `
        <div class="ai-row" id="tl-action-${key}">
            <span class="label">${ACTION_LABELS[key]}</span>
            <div class="ai-bar"><div class="fill"></div></div>
            <span class="value">-</span>
        </div>`).join("");

    ends.querySelector("#tl-ends-legend").innerHTML = END_REASONS
        .map(reason => `<span class="tl-key" style="background:var(--end-${reason})"></span>${END_LABELS[reason]}`)
        .join(" ");

    const style = getComputedStyle(telemetry);
    const color = name => style.getPropertyValue(name).trim();
    telemetryColors = {
        bg: color("--chart-bg"), line: color("--panel-line"), fg: color("--panel-fg"), muted: color("--panel-muted"),
        lcd: color("--lcd"), lcdDim: color("--lcd-dim"), hot: color("--hot"), bad: color("--bad"),
        ends: Object.fromEntries(END_REASONS.map(reason => [reason, color("--end-" + reason)])),
    };

    makeTelemetryFoldable();
    updateTelemetryScale();
    window.addEventListener("resize", () => { staticChartsKey = ""; });
    setInterval(refreshTelemetry, PANEL_REFRESH_MS);
    refreshTelemetry();
}

// ── Escala: texto legível mesmo com o zoom do fit-screen.js ──
// O body inteiro é reduzido pelo zoom (~0,7 a 1). Para o menor texto da telemetria ficar com ~11 px na tela, o tamanho em CSS
// cresce quando o zoom cai. As variáveis valem para os cards (--tl-small: legendas, rótulos e títulos; --tl-num: números grandes).
let telemetryZoom = 0;
function bodyZoom() {
    return parseFloat(document.body.style.zoom) || 1;
}
function updateTelemetryScale() {
    const zoom = bodyZoom();
    if (zoom === telemetryZoom) return;
    telemetryZoom = zoom;
    const clamp = (min, value, max) => Math.min(max, Math.max(min, value));
    document.body.style.setProperty("--tl-small", clamp(12.5, 11.4 / zoom, 14.5).toFixed(1) + "px");
    document.body.style.setProperty("--tl-num", clamp(17, 14 / zoom, 20).toFixed(1) + "px");
    staticChartsKey = "";   // o texto dos canvases também muda de tamanho
}
// Fonte do texto desenhado nos canvases (px de CSS): ~11,5 px na tela
function chartFontSize() {
    return Math.min(15, Math.max(13, Math.round(11.6 / bodyZoom() * 2) / 2));
}

// Cards recolhíveis (como as seções do painel): o título vira um botão; o estado fica em localStorage
function makeTelemetryFoldable() {
    const KEY = "ai-telemetry-folded";
    let folded;
    try { folded = JSON.parse(localStorage.getItem(KEY)); } catch (e) { folded = null; }
    if (!Array.isArray(folded)) folded = [];
    document.querySelectorAll(".tl-card").forEach(card => {
        const title = card.querySelector(":scope > h4");
        if (!title) return;
        const name = title.textContent.trim();
        title.tabIndex = 0;
        title.setAttribute("role", "button");
        const setFolded = value => {
            card.classList.toggle("folded", value);
            title.setAttribute("aria-expanded", String(!value));
        };
        const toggle = () => {
            setFolded(!card.classList.contains("folded"));
            const names = [...document.querySelectorAll(".tl-card.folded > h4")].map(h => h.textContent.trim());
            try { localStorage.setItem(KEY, JSON.stringify(names)); } catch (e) { /* sem armazenamento: vale só nesta sessão */ }
            staticChartsKey = "";
        };
        title.addEventListener("click", toggle);
        title.addEventListener("keydown", event => {
            if (event.key === "Enter" || event.key === " ") { event.preventDefault(); toggle(); }
        });
        setFolded(folded.includes(name));
    });
}

// ── Atualização ──

function refreshTelemetry() {
    updateTelemetryScale();
    refreshProgress();
    drawNetwork();
    refreshTfLoss();
    refreshDqnTelemetry();

    const last = training.history[training.history.length - 1];
    // o tamanho da janela entra na chave: os gráficos esticam com ela e precisam ser redesenhados
    const key = [training.history.length, last && last.generation, document.body.clientWidth, window.innerHeight,
        sizeKey("tl-evolution"), sizeKey("tl-ends")].join("|");
    if (key !== staticChartsKey) {
        staticChartsKey = key;
        drawEvolution();
        drawEnds();
    }
}

function sizeKey(id) {
    const canvas = document.getElementById(id);
    return canvas.clientWidth + "x" + canvas.clientHeight;
}

function refreshProgress() {
    // no treino em paralelo não há "nave atual": várias jogam ao mesmo tempo nos workers e só contam as que já terminaram
    const parallel = training.parallelRunning;
    const levelScores = parallel ? [] : training.levelScores;
    const shipsDone = training.index + levelScores.length / LEVEL_COUNT;
    const running = training.active && training.population !== null;

    setText("tl-generation", training.generation);
    setText("tl-ship", training.population ? (parallel ? training.index : training.index + 1) + "/" + POPULATION_SIZE : "-");
    setText("tl-level", running && !parallel ? training.level + "/" + LEVEL_COUNT : "-");
    setText("tl-fitness", running && !parallel ? currentFitness().toFixed(2) : "-");
    setText("tl-fps", running ? trainingFramesPerSecond.toLocaleString("pt-BR") : "-");
    setText("tl-elapsed", training.generationMs > 0 ? formatDuration(training.generationMs / 1000) : "-");
    setText("tl-eta", running && shipsDone > 0
        ? formatDuration(training.generationMs / 1000 / shipsDone * (POPULATION_SIZE - shipsDone))
        : "-");

    // uma casinha por nave: já jogou, jogando agora, ainda vai jogar
    const ships = document.getElementById("tl-ships");
    if (ships.children.length !== POPULATION_SIZE) {
        ships.innerHTML = Array.from({ length: POPULATION_SIZE }, () => "<span></span>").join("");
    }
    [...ships.children].forEach((cell, i) => {
        cell.className = i < training.index ? "done" : i === training.index && running && !parallel ? "current" : "";
    });

    document.querySelectorAll("#tl-levels div").forEach((cell, i) => {
        const done = i < levelScores.length;
        const current = running && !parallel && i === levelScores.length;
        cell.querySelector("strong").textContent = done ? Math.round(levelScores[i])
            : current ? Math.round(levelFitness()) : "-";
        cell.classList.toggle("current", current);
        cell.style.borderBottomColor = done ? telemetryColors.ends[training.levelEnds[i]] : "";
        cell.title = done ? END_LABELS[training.levelEnds[i]] : "";
        const boss = done ? training.levelBoss[i] : current ? bossProgress() : null;
        cell.querySelector("small").textContent = boss === null ? "chefe -"
            : boss >= 1 ? "chefe ✓" : boss === 0 ? "chefe 0%" : "chefe " + Math.round(boss * 100) + "%";
    });

    ACTION_KEYS.forEach(key => {
        const row = document.getElementById("tl-action-" + key);
        const share = training.actionTotal > 0 ? (training.actionFrames[key] || 0) / training.actionTotal : null;
        row.querySelector(".fill").style.width = (share === null ? 0 : share * 100) + "%";
        row.querySelector(".value").textContent = share === null ? "-" : Math.round(share * 100) + "%";
    });
}

// Chamado ao clicar em "Treinar": o gráfico de loss recomeça do zero
function resetTfLossChart() {
    tfLoss.epochs = [];
    tfLoss.total = 0;
}

// Chamado no onEpochEnd do trainModel com os logs do fit
function addTfLossEpoch(epoch, logs, totalEpochs) {
    tfLoss.epochs[epoch] = { loss: logs.loss, valLoss: logs.val_loss };
    tfLoss.total = totalEpochs;
    refreshTfLoss();
}

function refreshTfLoss() {
    const last = tfLoss.epochs[tfLoss.epochs.length - 1];
    setText("tl-tf-epoch", last ? tfLoss.epochs.length + "/" + tfLoss.total : "-");
    setText("tl-tf-loss", last ? last.loss.toFixed(4) : "-");
    setText("tl-tf-val-loss", last ? last.valLoss.toFixed(4) : "-");

    // o tamanho entra na chave: com a seção escondida o canvas mede 0, e precisa ser redesenhado quando ela aparece
    const canvas = document.getElementById("tl-tf-chart");
    const key = [tfLoss.epochs.length, canvas.clientWidth, canvas.clientHeight].join("|");
    if (key !== tfLossKey) {
        tfLossKey = key;
        drawTfLoss();
    }
}

function setText(id, text) {
    document.getElementById(id).textContent = text;
}

function formatDuration(seconds) {
    if (!isFinite(seconds)) return "-";
    const minutes = Math.floor(seconds / 60);
    return minutes > 0 ? minutes + "min " + String(Math.round(seconds % 60)).padStart(2, "0") + "s" : Math.round(seconds) + "s";
}

// ── Desenho ──
// Todo o texto dos canvases usa Inter com o tamanho de chartFontSize() (cresce quando o zoom da página cai).
// As margens dos eixos vêm do texto medido, e o desenho usa o tamanho real do canvas: nada é esticado.

const CHART_FONT_FAMILY = 'Inter, system-ui, "Segoe UI", sans-serif';
function setChartFont(ctx, px, weight) {
    ctx.font = (weight || 500) + " " + px + "px " + CHART_FONT_FAMILY;
}
function textWidth(ctx, text) {
    return ctx.measureText(text).width;
}

// Ajusta a resolução do canvas ao tamanho na tela (e à densidade de pixels), e limpa
function prepareCanvas(id) {
    const canvas = document.getElementById(id);
    const ratio = window.devicePixelRatio || 1;
    const width = canvas.clientWidth;
    const height = canvas.clientHeight;
    if (canvas.width !== Math.round(width * ratio) || canvas.height !== Math.round(height * ratio)) {
        canvas.width = Math.round(width * ratio);
        canvas.height = Math.round(height * ratio);
    }
    const ctx = canvas.getContext("2d");
    ctx.setTransform(ratio, 0, 0, ratio, 0, 0);
    ctx.clearRect(0, 0, width, height);
    const fontPx = chartFontSize();
    setChartFont(ctx, fontPx);
    ctx.textBaseline = "middle";
    return { ctx, width, height, fontPx };
}

function emptyMessage(chart, text) {
    chart.ctx.fillStyle = telemetryColors.muted;
    chart.ctx.textAlign = "center";
    chart.ctx.fillText(text, chart.width / 2, chart.height / 2);
}

// Grade horizontal discreta (tracejada) com o valor de cada linha à esquerda
function drawGrid(chart, pad, rows, format) {
    const { ctx } = chart;
    ctx.textAlign = "right";
    ctx.setLineDash([2, 4]);
    rows.forEach(({ y, value }) => {
        ctx.strokeStyle = telemetryColors.line;
        ctx.beginPath();
        ctx.moveTo(pad.left, y);
        ctx.lineTo(chart.width - pad.right, y);
        ctx.stroke();
        ctx.fillStyle = telemetryColors.muted;
        ctx.fillText(format(value), pad.left - 7, y);
    });
    ctx.setLineDash([]);
}

// Linha com o ponto final destacado; a série principal é mais grossa
function drawSeries(ctx, points, color, lineWidth, dot) {
    ctx.strokeStyle = color;
    ctx.lineWidth = lineWidth;
    ctx.lineJoin = "round";
    ctx.beginPath();
    points.forEach(([x, y], i) => (i === 0 ? ctx.moveTo(x, y) : ctx.lineTo(x, y)));
    ctx.stroke();
    ctx.lineWidth = 1;
    if (dot) {
        const [x, y] = points[points.length - 1];
        ctx.fillStyle = color;
        ctx.beginPath();
        ctx.arc(x, y, lineWidth + 1.5, 0, Math.PI * 2);
        ctx.fill();
    }
}

// Preenchimento suave embaixo da série principal
function fillUnder(ctx, points, baseY, color) {
    const gradient = ctx.createLinearGradient(0, Math.min(...points.map(p => p[1])), 0, baseY);
    gradient.addColorStop(0, color + "40");
    gradient.addColorStop(1, color + "00");
    ctx.fillStyle = gradient;
    ctx.beginPath();
    ctx.moveTo(points[0][0], baseY);
    points.forEach(([x, y]) => ctx.lineTo(x, y));
    ctx.lineTo(points[points.length - 1][0], baseY);
    ctx.closePath();
    ctx.fill();
}

function drawEvolution() {
    const chart = prepareCanvas("tl-evolution");
    const { ctx, width, height, fontPx } = chart;
    const history = training.history;
    if (history.length < 2) return emptyMessage(chart, "Aparece depois de 2 gerações completas.");

    const top = Math.max(...history.map(h => h.best)) || 1;
    const lastBest = history[history.length - 1].best;
    const pad = { left: textWidth(ctx, top.toFixed(1)) + 16, right: textWidth(ctx, lastBest.toFixed(1)) + 20, top: fontPx * 0.7 + 4, bottom: fontPx + 12 };
    const x = i => pad.left + (i / (history.length - 1)) * (width - pad.left - pad.right);
    const y = v => height - pad.bottom - (v / top) * (height - pad.top - pad.bottom);

    drawGrid(chart, pad, [0, 0.5, 1].map(f => ({ y: y(top * f), value: top * f })), v => v.toFixed(1));
    ctx.fillStyle = telemetryColors.muted;
    ctx.textAlign = "left";
    ctx.fillText("ger. " + history[0].generation, pad.left, height - fontPx / 2 - 3);
    ctx.textAlign = "right";
    ctx.fillText("ger. " + history[history.length - 1].generation, width - pad.right, height - fontPx / 2 - 3);

    const best = history.map((h, i) => [x(i), y(h.best)]);
    const average = history.map((h, i) => [x(i), y(h.average)]);
    fillUnder(ctx, best, y(0), telemetryColors.lcd);
    drawSeries(ctx, average, telemetryColors.muted, 1.5, true);
    drawSeries(ctx, best, telemetryColors.lcd, 2.5, true);

    // valor final de cada série, ao lado do último ponto (afastados se ficarem juntos)
    const labels = [[lastBest, best[best.length - 1][1], telemetryColors.lcd], [history[history.length - 1].average, average[average.length - 1][1], telemetryColors.muted]];
    if (Math.abs(labels[0][1] - labels[1][1]) < fontPx * 1.1) {
        const shift = (fontPx * 1.1 - Math.abs(labels[0][1] - labels[1][1])) / 2;
        const upper = labels[0][1] <= labels[1][1] ? 0 : 1;
        labels[upper][1] -= shift;
        labels[1 - upper][1] += shift;
    }
    ctx.textAlign = "left";
    labels.forEach(([value, ly, color]) => {
        ctx.fillStyle = color;
        ctx.fillText(value.toFixed(1), width - pad.right + 8, ly);
    });
}

// Loss de treino e de validação por epoch. O eixo x vai até o total de epochs: a linha cresce conforme o treino anda
function drawTfLoss() {
    const chart = prepareCanvas("tl-tf-chart");
    const { ctx, width, height, fontPx } = chart;
    const epochs = tfLoss.epochs;
    if (epochs.length === 0) return emptyMessage(chart, "Aparece no fim da 1ª epoch.");

    // o eixo y vai do menor ao maior valor (com folga): as diferenças de loss costumam ser pequenas
    const values = epochs.flatMap(e => [e.loss, e.valLoss]);
    const margin = (Math.max(...values) - Math.min(...values)) * 0.1 || Math.max(...values) * 0.1 || 0.01;
    const low = Math.max(0, Math.min(...values) - margin);
    const high = Math.max(...values) + margin;

    const pad = { left: textWidth(ctx, high.toFixed(3)) + 16, right: 10, top: fontPx * 0.7 + 4, bottom: fontPx + 12 };
    const x = i => pad.left + (i / Math.max(1, tfLoss.total - 1)) * (width - pad.left - pad.right);
    const y = v => height - pad.bottom - ((v - low) / (high - low)) * (height - pad.top - pad.bottom);

    drawGrid(chart, pad, [0, 0.5, 1].map(f => { const v = low + (high - low) * f; return { y: y(v), value: v }; }), v => v.toFixed(3));
    ctx.fillStyle = telemetryColors.muted;
    ctx.textAlign = "left";
    ctx.fillText("epoch 1", pad.left, height - fontPx / 2 - 3);
    ctx.textAlign = "right";
    ctx.fillText("epoch " + tfLoss.total, width - pad.right, height - fontPx / 2 - 3);

    // validação por baixo (cor quente, fina), loss de treino por cima (série principal); bolinha em cada epoch
    [["valLoss", telemetryColors.hot, 1.75], ["loss", telemetryColors.lcd, 2.5]].forEach(([field, color, lineWidth]) => {
        const points = epochs.map((e, i) => [x(i), y(e[field])]);
        drawSeries(ctx, points, color, lineWidth, false);
        ctx.fillStyle = color;
        points.forEach(([px, py]) => {
            ctx.beginPath();
            ctx.arc(px, py, 2.5, 0, Math.PI * 2);
            ctx.fill();
        });
    });
}

// Mistura duas cores "#rrggbb": t = 0 → a, t = 1 → b
function mixColor(a, b, t) {
    const parse = hex => [1, 3, 5].map(i => parseInt(hex.slice(i, i + 2), 16));
    const [ca, cb] = [parse(a), parse(b)];
    return "rgb(" + ca.map((v, i) => Math.round(v + (cb[i] - v) * t)).join(",") + ")";
}

function drawEnds() {
    const chart = prepareCanvas("tl-ends");
    const { ctx, width, height } = chart;
    const last = [...training.history].reverse().find(h => h.levelEnds);
    if (!last) return emptyMessage(chart, "Aparece depois da 1ª geração completa.");

    const pad = { left: 0, right: 8, top: 4, bottom: 4 };
    const rowH = (height - pad.top - pad.bottom) / LEVEL_COUNT;
    const barH = Math.min(rowH - 4, 56);
    // a letra cresce com a altura da barra (sem passar de 18 px), para não sobrar barra grande com texto minúsculo
    const px = Math.min(18, Math.max(chart.fontPx, barH * 0.42));
    setChartFont(ctx, px, 600);
    pad.left = textWidth(ctx, "F8") + 14;
    const barW = width - pad.left - pad.right;

    last.levelEnds.forEach((counts, l) => {
        const total = END_REASONS.reduce((sum, reason) => sum + counts[reason], 0) || 1;
        const centerY = pad.top + l * rowH + rowH / 2;
        ctx.fillStyle = telemetryColors.muted;
        ctx.textAlign = "left";
        ctx.fillText("F" + (l + 1), 6, centerY);

        let x = pad.left;
        END_REASONS.forEach(reason => {
            const w = (counts[reason] / total) * barW;
            if (w <= 0) return;
            ctx.fillStyle = telemetryColors.ends[reason];
            ctx.fillRect(x, centerY - barH / 2, Math.max(1, w - 1), barH);
            const text = String(counts[reason]);
            if (w > textWidth(ctx, text) + 8) {
                ctx.fillStyle = "#1b2117";
                ctx.textAlign = "center";
                ctx.fillText(text, x + w / 2, centerY);
            }
            x += w;
        });
    });
}

// O diagrama da rede: entradas à esquerda, as camadas escondidas no meio, saídas à direita
function drawNetwork() {
    const chart = prepareCanvas("tl-network");
    const { ctx, width, height } = chart;
    if (width < 40 || height < 40) return;

    const playing = !isMainScreen && currentLevel && currentLevel.player;
    const inputs = playing ? getInputs(getState()) : new Array(INPUT_COUNT).fill(0);
    const hiddenValues = [];   // o valor de cada neurônio, camada por camada
    network.hidden.reduce((values, layer) => {
        const next = runLayer(values, layer);
        hiddenValues.push(next);
        return next;
    }, inputs);
    const outputs = predict(network, inputs);   // já inclui o peso de cada tecla

    // tamanhos: a letra segue o espaço de cada linha de entrada (a coluna mais apertada); se faltar altura, a letra encolhe
    // até ~10 px e, abaixo disso, só uma entrada sim, outra não recebe rótulo (as bolinhas continuam todas)
    const pad = 14;
    const rowStep = (height - pad * 2) / INPUT_COUNT;
    let fontPx = Math.min(Math.max(chart.fontPx, Math.min(17, rowStep * 0.62)), rowStep * 0.85);
    let labelEvery = 1;
    if (fontPx < 10) { fontPx = Math.min(chart.fontPx, rowStep * 1.7); labelEvery = 2; }
    const radius = Math.min(9, Math.max(4, rowStep * 0.3));
    const outputLabels = ACTION_KEYS.map(key => ACTION_LABELS[key]);
    let leftX, rightX;
    for (;;) {
        setChartFont(ctx, fontPx);
        const inputLabelW = Math.max(...INPUT_LABELS.map(label => textWidth(ctx, label)));
        const valueW = textWidth(ctx, "0.00");
        leftX = 6 + valueW + 10 + inputLabelW + 12 + radius;
        rightX = width - (radius + 12 + Math.max(...outputLabels.map(label => textWidth(ctx, label + "  0.00"))) + 8);
        if (rightX - leftX >= width * 0.28 || fontPx <= 9) break;
        fontPx -= 0.5;   // janela estreita: a letra encolhe um pouco para sobrar espaço às camadas escondidas
    }

    const gap = (rightX - leftX) / (hiddenValues.length + 1);
    const columns = [
        { x: leftX, values: inputs, labels: INPUT_LABELS },
        ...hiddenValues.map((values, l) => ({ x: leftX + gap * (l + 1), values: values, labels: null })),
        { x: rightX, values: outputs, labels: outputLabels },
    ];
    columns.forEach(column => {
        const step = (height - pad * 2) / column.values.length;
        column.y = column.values.map((_, i) => pad + step * (i + 0.5));
    });

    // linhas: uma por peso
    const layers = [...network.hidden, network.output];
    const maxWeight = Math.max(...layers.flat().flatMap(n => n.weights.map(Math.abs))) || 1;
    layers.forEach((layer, l) => {
        const from = columns[l];
        const to = columns[l + 1];
        layer.forEach((neuron, n) => {
            neuron.weights.forEach((weight, i) => {
                const strength = Math.abs(weight) / maxWeight;
                ctx.strokeStyle = weight >= 0 ? telemetryColors.lcd : telemetryColors.bad;
                ctx.globalAlpha = 0.1 + strength * 0.7;
                ctx.lineWidth = 0.5 + strength * 2.5;
                ctx.beginPath();
                ctx.moveTo(from.x, from.y[i]);
                ctx.lineTo(to.x, to.y[n]);
                ctx.stroke();
            });
        });
    });
    ctx.globalAlpha = 1;
    ctx.lineWidth = 1;

    // bolinhas: o valor de cada neurônio agora; rótulos e valores nas pontas
    setChartFont(ctx, fontPx);
    columns.forEach((column, c) => {
        column.values.forEach((value, i) => {
            const isOutput = c === columns.length - 1;
            const pressed = isOutput && value > pressThreshold;
            ctx.fillStyle = pressed ? telemetryColors.hot : mixColor(telemetryColors.bg, telemetryColors.lcd, value);
            ctx.strokeStyle = telemetryColors.muted;
            ctx.beginPath();
            ctx.arc(column.x, column.y[i], isOutput || c === 0 ? radius : Math.min(radius, 8), 0, Math.PI * 2);
            ctx.fill();
            ctx.stroke();

            if (!column.labels || (!isOutput && i % labelEvery !== 0)) return;
            ctx.fillStyle = pressed ? telemetryColors.hot : telemetryColors.fg;
            ctx.textAlign = isOutput ? "left" : "right";
            const labelX = isOutput ? column.x + radius + 8 : column.x - radius - 8;
            ctx.fillText(column.labels[i], labelX, column.y[i]);
            ctx.fillStyle = pressed ? telemetryColors.hot : telemetryColors.muted;
            if (isOutput) {
                ctx.textAlign = "right";
                ctx.fillText(value.toFixed(2), width - 8, column.y[i]);
            }
            else {
                ctx.textAlign = "left";
                ctx.fillText(value.toFixed(2), 6, column.y[i]);
            }
        });
    });
}

createTelemetry();
