// Janela do benchmark (a lógica está em benchmark.js): escolher modelos, rodar as partidas nos workers e ler a tabela.

function benchEl(tag, props = {}, ...children) {
    const element = document.createElement(tag);
    Object.entries(props).forEach(([key, value]) => {
        if (key === "class") element.className = value;
        else if (key === "text") element.textContent = value;
        else if (key.startsWith("on")) element.addEventListener(key.slice(2), value);
        else element.setAttribute(key, value);
    });
    children.flat().forEach(child => { if (child) element.append(child); });
    return element;
}

const BENCH_END_NAMES = { cleared: "venceu", timeout: "tempo", terrain: "terreno", enemy: "inimigo", boss: "chefe", shot: "tiro" };

function createBenchmark() {
    const dialog = benchEl("dialog", { id: "ai-bench-dialog" });
    dialog.innerHTML = `
        <div class="bench-head">
            <h3>Benchmark de modelos</h3>
            <button type="button" id="bench-close">fechar</button>
        </div>
        <p class="bench-note">Cada modelo joga as <b>mesmas partidas</b> (8 fases cada, mesmas sementes e mesmos inimigos) nos workers, e todos são medidos
        pela <b>mesma régua</b>. A diferença só conta se for maior que a variação das partidas. A nota que o treino deu <b>não</b> serve para comparar:
        a régua dela sobe durante o treino.</p>
        <div class="bench-grid">
            <section class="bench-side">
                <h4>MODELOS</h4>
                <ul id="bench-models"></ul>
                <div class="bench-buttons">
                    <button type="button" id="bench-save">Guardar o melhor do treino…</button>
                    <button type="button" id="bench-export">Exportar</button>
                    <button type="button" id="bench-import">Importar</button>
                    <input type="file" id="bench-import-file" accept=".json,application/json" hidden>
                </div>
                <details class="bench-experiment" id="bench-experiment">
                    <summary>Experimento automático</summary>
                    <p class="bench-note">Treina cada configuração <b>do zero</b>, pelo mesmo número de gerações e mais de uma vez, guarda o melhor
                    modelo de cada treino e roda o benchmark entre todos. Não mexe no treino atual nem no arquivo salvo.</p>
                    <ul id="bench-presets"></ul>
                    <label class="bench-games">Gerações por treino
                        <input type="number" id="bench-exp-gens" min="${EXPERIMENT_MIN_GENERATIONS}" max="${EXPERIMENT_MAX_GENERATIONS}" step="5" value="${EXPERIMENT_DEFAULT_GENERATIONS}">
                    </label>
                    <label class="bench-games">Treinos por configuração
                        <input type="number" id="bench-exp-reps" min="1" max="${EXPERIMENT_MAX_REPS}" step="1" value="${EXPERIMENT_DEFAULT_REPS}">
                    </label>
                    <button type="button" id="bench-exp-run">Rodar experimento</button>
                </details>
                <label class="bench-games">Partidas por modelo
                    <input type="number" id="bench-games" min="${BENCH_MIN_GAMES}" max="${BENCH_MAX_GAMES}" step="5" value="${BENCH_DEFAULT_GAMES}">
                </label>
                <div class="bench-buttons">
                    <button type="button" id="bench-run" class="bench-primary">Rodar benchmark</button>
                    <button type="button" id="bench-cancel" hidden>Cancelar</button>
                </div>
                <progress id="bench-progress" max="1" value="0" hidden></progress>
                <p class="bench-note" id="bench-status"></p>
            </section>
            <section class="bench-results" id="bench-results" aria-live="polite">
                <p class="bench-note">Escolha dois ou mais modelos e clique em <b>Rodar benchmark</b>. Para ter o que comparar, guarde o melhor modelo de
                cada treino (com uma configuração pronta diferente em cada um).</p>
            </section>
        </div>`;
    document.body.appendChild(dialog);

    const status = dialog.querySelector("#bench-status");
    const progress = dialog.querySelector("#bench-progress");
    const runButton = dialog.querySelector("#bench-run");
    const cancelButton = dialog.querySelector("#bench-cancel");
    const selected = new Set(["current"]);
    const chosenPresets = new Set(TRAINING_PRESETS.map(preset => preset.id));
    let running = false;
    let cancelled = false;
    let lastResult = null;

    // o melhor do treino de agora entra sempre na lista (sem precisar guardar), com id fixo
    function availableModels() {
        const models = loadModelLibrary();
        const current = modelFromTraining("Treino atual (melhor)");
        if (current) { current.id = "current"; models.unshift(current); }
        return models;
    }

    function describeModel(model) {
        const weights = model.genome.length;
        return `${model.hiddenLayers} × ${model.hiddenCount} · ${weights} pesos` + (model.generation ? ` · geração ${model.generation}` : "");
    }

    function renderModels() {
        const list = dialog.querySelector("#bench-models");
        list.replaceChildren();
        const models = availableModels();
        if (models.length === 0) {
            list.append(benchEl("li", { class: "bench-empty", text: "Nenhum modelo ainda. Treine uma geração e use “Guardar o melhor do treino”." }));
        }
        models.forEach(model => {
            const box = benchEl("input", { type: "checkbox", id: "bench-m-" + model.id });
            box.checked = selected.has(model.id);
            box.addEventListener("change", () => { box.checked ? selected.add(model.id) : selected.delete(model.id); });
            const label = benchEl("label", { for: "bench-m-" + model.id }, benchEl("strong", { text: model.name }), benchEl("small", { text: describeModel(model) }));
            const item = benchEl("li", {}, box, label);
            if (model.id !== "current") {
                item.append(benchEl("button", {
                    type: "button", class: "bench-remove", title: "Remover este modelo", "aria-label": "Remover " + model.name, text: "✕",
                    onclick: () => { removeModelFromLibrary(model.id); selected.delete(model.id); renderModels(); },
                }));
            }
            list.append(item);
        });
        dialog.querySelector("#bench-save").disabled = !training.bestEver;
    }

    function renderPresets() {
        const list = dialog.querySelector("#bench-presets");
        list.replaceChildren(...TRAINING_PRESETS.map(preset => {
            const box = benchEl("input", { type: "checkbox", id: "bench-p-" + preset.id });
            box.checked = chosenPresets.has(preset.id);
            box.addEventListener("change", () => { box.checked ? chosenPresets.add(preset.id) : chosenPresets.delete(preset.id); });
            return benchEl("li", {}, box, benchEl("label", { for: "bench-p-" + preset.id }, benchEl("strong", { text: preset.name }),
                benchEl("small", { text: `${preset.population} naves por geração` })));
        }));
    }
    renderPresets();

    function setBusy(busy) {
        running = busy;
        runButton.disabled = busy;
        cancelButton.hidden = !busy;
        progress.hidden = !busy;
        dialog.querySelectorAll("#bench-models input, #bench-save, #bench-import, #bench-games, #bench-exp-run, #bench-presets input, #bench-exp-gens, #bench-exp-reps").forEach(control => { control.disabled = busy; });
    }

    // ── guardar, exportar, importar ──
    dialog.querySelector("#bench-save").addEventListener("click", () => {
        if (!training.bestEver) return;
        const suggestion = `${HIDDEN_LAYERS} × ${HIDDEN_COUNT}, geração ${training.bestEver.generation}`;
        const name = window.prompt("Nome do modelo:", suggestion);
        if (!name || !name.trim()) return;
        const model = modelFromTraining(name.trim().slice(0, 60));
        if (!isValidModel(model) || !addModelToLibrary(model)) { status.textContent = "Não foi possível guardar o modelo (armazenamento do navegador cheio ou desligado)."; return; }
        selected.add(model.id);
        status.textContent = `Modelo “${model.name}” guardado.`;
        renderModels();
    });
    dialog.querySelector("#bench-export").addEventListener("click", () => {
        const blob = new Blob([exportModelLibrary()], { type: "application/json" });
        const link = benchEl("a", { href: URL.createObjectURL(blob), download: "modelos-space-impact.json" });
        document.body.append(link);
        link.click();
        link.remove();
        URL.revokeObjectURL(link.href);
    });
    dialog.querySelector("#bench-import").addEventListener("click", () => dialog.querySelector("#bench-import-file").click());
    dialog.querySelector("#bench-import-file").addEventListener("change", async event => {
        const file = event.target.files[0];
        event.target.value = "";
        if (!file) return;
        try {
            const added = importModelLibrary(await file.text());
            status.textContent = added > 0 ? `${added} modelo(s) importado(s).` : "Nenhum modelo novo no arquivo (ou o formato não bate com esta rede).";
        } catch (error) {
            status.textContent = "Não foi possível importar: " + error.message;
        }
        renderModels();
    });

    // ── rodar ──
    cancelButton.addEventListener("click", () => { cancelled = true; status.textContent = "Cancelando: as partidas em andamento terminam…"; });
    runButton.addEventListener("click", async () => {
        if (running) return;
        const models = availableModels().filter(model => selected.has(model.id));
        const games = Math.max(BENCH_MIN_GAMES, Math.min(BENCH_MAX_GAMES, Math.round(Number(dialog.querySelector("#bench-games").value) || BENCH_DEFAULT_GAMES)));
        dialog.querySelector("#bench-games").value = games;
        if (models.length < 2) { status.textContent = "Escolha pelo menos dois modelos para comparar."; return; }
        if (training.active) { status.textContent = "Pause o treino antes: o benchmark usa os mesmos workers."; return; }
        if (!parallelSupported()) { status.textContent = "Este navegador não tem Web Workers; o benchmark precisa deles."; return; }

        cancelled = false;
        setBusy(true);
        progress.value = 0;
        const started = performance.now();
        status.textContent = `Jogando ${games} partidas de ${models.length} modelos…`;
        try {
            const result = await runBenchmark(models, games, (done, total) => { progress.value = done / total; }, () => cancelled);
            if (!result) {
                status.textContent = "Cancelado antes de haver partidas suficientes.";
            } else {
                lastResult = result;
                renderResult(result);
                status.textContent = `${result.games} partidas por modelo em ${((performance.now() - started) / 1000).toFixed(1)} s` + (result.games < games ? " (cancelado: só contam as partidas que todos terminaram)." : ".");
            }
        } catch (error) {
            console.error(error);
            status.textContent = "O benchmark falhou: " + (error.message || error).toString().split("\n")[0];
        } finally {
            setBusy(false);
        }
    });

    // ── experimento automático ──
    const formatDuration = seconds => {
        const total = Math.round(seconds);
        return total >= 3600 ? `${Math.floor(total / 3600)} h ${Math.floor(total % 3600 / 60)} min` : total >= 60 ? `${Math.floor(total / 60)} min ${total % 60} s` : `${total} s`;
    };
    const readNumber = (id, min, max, fallback) => {
        const input = dialog.querySelector(id);
        const value = Math.max(min, Math.min(max, Math.round(Number(input.value) || fallback)));
        input.value = value;
        return value;
    };
    dialog.querySelector("#bench-exp-run").addEventListener("click", async () => {
        if (running) return;
        const presets = TRAINING_PRESETS.filter(preset => chosenPresets.has(preset.id));
        const generations = readNumber("#bench-exp-gens", EXPERIMENT_MIN_GENERATIONS, EXPERIMENT_MAX_GENERATIONS, EXPERIMENT_DEFAULT_GENERATIONS);
        const reps = readNumber("#bench-exp-reps", 1, EXPERIMENT_MAX_REPS, EXPERIMENT_DEFAULT_REPS);
        const games = readNumber("#bench-games", BENCH_MIN_GAMES, BENCH_MAX_GAMES, BENCH_DEFAULT_GAMES);
        if (presets.length * reps < 2) { status.textContent = "Escolha pelo menos duas configurações (ou 2 treinos) para haver o que comparar."; return; }
        if (training.active) { status.textContent = "Pause o treino antes: o experimento usa os mesmos workers."; return; }
        if (!parallelSupported()) { status.textContent = "Este navegador não tem Web Workers; o experimento precisa deles."; return; }
        const runs = presets.length * reps;
        if (!window.confirm(`${runs} treinos de ${generations} gerações (${presets.length} configurações × ${reps}), mais o benchmark. Pode levar de minutos a horas, `
            + `conforme as gerações e a máquina; dá para cancelar (os treinos prontos ficam guardados). O treino atual e o arquivo salvo não são tocados. Continuar?`)) return;

        cancelled = false;
        setBusy(true);
        progress.value = 0;
        const started = performance.now();
        let result = null;
        try {
            const training_ = await runExperimentTraining({ presets, generations, reps }, info => {
                const done = (info.run - 1) * generations + info.generation;
                const fraction = done / (runs * generations);
                progress.value = fraction * 0.9;   // os últimos 10% da barra são o benchmark
                const elapsed = (performance.now() - started) / 1000;
                status.textContent = `Treino ${info.run}/${runs} · ${info.preset.name} (treino ${info.rep}/${reps}) · geração ${info.generation}/${generations}`
                    + ` · melhor nota da geração ${info.best.toFixed(2)} · falta ~${formatDuration(elapsed / fraction * (1 - fraction))}`;
            }, () => cancelled);
            renderModels();
            if (training_.cancelled) {
                status.textContent = `Cancelado. ${training_.models.length} modelo(s) já treinado(s) ficaram guardados; use “Rodar benchmark” para compará-los.`;
                return;
            }
            training_.models.forEach(model => selected.add(model.id));
            renderModels();
            status.textContent = `Treinos prontos (${formatDuration((performance.now() - started) / 1000)}). Rodando o benchmark: ${games} partidas × ${training_.models.length} modelos…`;
            result = await runBenchmark(training_.models, games, (done, total) => { progress.value = 0.9 + 0.1 * done / total; }, () => cancelled);
            if (result) {
                lastResult = result;
                renderResult(result, summarizeByPreset(result.models, result.summaries));
                status.textContent = `Experimento pronto em ${formatDuration((performance.now() - started) / 1000)}: ${runs} treinos de ${generations} gerações, ${result.games} partidas por modelo.`;
            }
        } catch (error) {
            console.error(error);
            status.textContent = "O experimento falhou: " + (error.message || error).toString().split("\n")[0];
        } finally {
            setBusy(false);
        }
    });

    // ── resultado ──
    const pct = value => Math.round(value * 100) + "%";

    function renderResult(result, groups) {
        const box = dialog.querySelector("#bench-results");
        box.replaceChildren();

        const rows = result.ranking.map(entry => {
            const model = result.models[entry.index];
            const summary = result.summaries[entry.index];
            const verdictClass = entry.verdict === "melhor" ? "best" : entry.verdict === "pior" ? "worse" : "tie";
            return benchEl("tr", {},
                benchEl("td", { text: entry.position }),
                benchEl("td", { class: "bench-name", text: model.name }),
                benchEl("td", { text: `${model.hiddenLayers} × ${model.hiddenCount}` }),
                benchEl("td", { class: "bench-num", text: `${summary.fitness.toFixed(2)} ± ${summary.fitnessCi.toFixed(2)}`, title: `desvio ${summary.fitnessStd.toFixed(2)} entre as ${summary.games} partidas` }),
                benchEl("td", {}, benchEl("span", { class: "bench-verdict " + verdictClass, text: entry.verdict })),
                benchEl("td", { class: "bench-num", text: summary.clearedPerGame.toFixed(2) }),
                benchEl("td", { class: "bench-num", text: summary.bossPerGame.toFixed(2) }));
        });
        box.append(
            benchEl("h4", { text: `RESULTADO · ${result.games} PARTIDAS POR MODELO` }),
            benchEl("table", { class: "bench-table" },
                benchEl("thead", {}, benchEl("tr", {}, ...["#", "Modelo", "Rede", "Nota (média ± IC 95%)", "Contra o melhor", "Fases vencidas (de 8)", "Chefe (soma, de 8)"].map(text => benchEl("th", { text })))),
                benchEl("tbody", {}, rows)));

        // por configuração (só no experimento): a variação ENTRE os treinos é a que importa para escolher uma configuração
        if (groups && groups.length > 0) {
            const groupRows = groups.map((group, i) => benchEl("tr", {},
                benchEl("td", { text: i + 1 }),
                benchEl("td", { class: "bench-name", text: group.name }),
                benchEl("td", { text: `${group.hiddenLayers} × ${group.hiddenCount}` }),
                benchEl("td", { class: "bench-num", text: group.treinos }),
                benchEl("td", { class: "bench-num", text: group.error === null ? group.mean.toFixed(2) : `${group.mean.toFixed(2)} ± ${group.ci.toFixed(2)}`,
                    title: group.error === null ? "um treino só: não dá para separar sorte de configuração" : `desvio ${group.std.toFixed(2)} entre os ${group.treinos} treinos` }),
                benchEl("td", {}, benchEl("span", { class: "bench-verdict " + (group.verdict === "melhor" ? "best" : group.verdict === "pior" ? "worse" : "tie"), text: group.verdict })),
                benchEl("td", { class: "bench-num", text: group.clearedMean.toFixed(2) }),
                benchEl("td", { class: "bench-num", text: group.bossMean.toFixed(2) }),
                benchEl("td", { class: "bench-num", text: formatDuration(group.secondsMean) })));
            box.append(
                benchEl("h4", { text: "POR CONFIGURAÇÃO · MÉDIA DOS TREINOS" }),
                benchEl("table", { class: "bench-table" },
                    benchEl("thead", {}, benchEl("tr", {}, ...["#", "Configuração", "Rede", "Treinos", "Nota (média ± IC 95%, entre treinos)", "Contra a melhor", "Fases vencidas", "Chefe", "Tempo por treino"].map(text => benchEl("th", { text })))),
                    benchEl("tbody", {}, groupRows)));
        }

        // por fase: % de partidas em que a fase foi vencida e progresso médio contra o chefe
        const levelRows = result.ranking.map(entry => benchEl("tr", {},
            benchEl("td", { class: "bench-name", text: result.models[entry.index].name }),
            ...result.summaries[entry.index].levels.map(level => benchEl("td", {
                class: "bench-level",
                style: `--fill:${Math.round(level.cleared * 100)}%`,
                title: `pontos médios ${Math.round(level.points)}` + (level.mainDeath ? ` · mais comum quando não venceu: ${BENCH_END_NAMES[level.mainDeath]}` : ""),
            }, benchEl("b", { text: pct(level.cleared) }), benchEl("small", { text: "chefe " + pct(level.boss) })))));
        box.append(
            benchEl("h4", { text: "POR FASE · VENCEU / PROGRESSO CONTRA O CHEFE" }),
            benchEl("table", { class: "bench-table bench-levels" },
                benchEl("thead", {}, benchEl("tr", {}, benchEl("th", { text: "Modelo" }), ...Array.from({ length: LEVEL_COUNT }, (_, i) => benchEl("th", { text: "F" + (i + 1) })))),
                benchEl("tbody", {}, levelRows)),
            benchEl("p", { class: "bench-note", text: "Régua do teste (pontos de referência por fase): " + result.records.map(Math.round).join(" · ") + ". Vale só para esta tabela: a nota de uma tabela não se compara com a de outra; para isso use as colunas de fases vencidas e chefe." }),
            benchEl("button", { type: "button", text: "Copiar tabela", onclick: async event => {
                try { await navigator.clipboard.writeText(benchmarkToText(result)); event.target.textContent = "Copiado"; }
                catch (e) { status.textContent = "Não deu para copiar; a tabela foi impressa no console."; console.log(benchmarkToText(result)); }
            } }));
    }

    dialog.querySelector("#bench-close").addEventListener("click", () => dialog.close());
    document.getElementById("ai-bench-open").addEventListener("click", () => {
        renderModels();
        if (!dialog.open) dialog.showModal();
    });
}

// Texto em Markdown, para colar num documento
function benchmarkToText(result) {
    const lines = ["| # | Modelo | Rede | Nota (média ± IC 95%) | Contra o melhor | Fases vencidas | Chefe (soma) |", "|---|---|---|---|---|---|---|"];
    result.ranking.forEach(entry => {
        const model = result.models[entry.index];
        const s = result.summaries[entry.index];
        lines.push(`| ${entry.position} | ${model.name} | ${model.hiddenLayers} × ${model.hiddenCount} | ${s.fitness.toFixed(2)} ± ${s.fitnessCi.toFixed(2)} | ${entry.verdict} | ${s.clearedPerGame.toFixed(2)} | ${s.bossPerGame.toFixed(2)} |`);
    });
    lines.push("", `${result.games} partidas por modelo; sementes ${BENCH_SEED_BASE} a ${BENCH_SEED_BASE + result.games - 1}.`);
    return lines.join("\n");
}

createBenchmark();
