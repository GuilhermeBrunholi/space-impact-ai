# Documentação — IA jogando Space Impact

Esta pasta explica **tudo** o que foi construído em cima do jogo original para colocar uma inteligência artificial
para jogar Space Impact: dos sensores até a evolução das redes neurais, o treino, a telemetria e as decisões tomadas
pelo caminho (inclusive os erros e como foram descobertos).

O jogo em si (`game.js`, `style.css`, imagens) é o projeto original. As únicas mudanças no `game.js` são duas variáveis
(`shotFiredThisFrame`, `specialFiredThisFrame`) que a gravação de partidas usa e o limitador de 60 passos por segundo
(`GAME_STEP_MS`, para monitores acima de 60 Hz); o resto da IA vive em arquivos próprios
que leem e controlam o jogo "por fora".

## Versão em HTML

Toda esta documentação também existe como **uma página só**, com sumário lateral e os diagramas desenhados:
[`docs/documentacao.html`](documentacao.html). Com o servidor rodando, abra
**http://localhost:8000/docs/documentacao.html** (ou dê dois cliques no arquivo; precisa de internet para as
fontes e o conversor de Markdown).

A página é **gerada** a partir destes `.md`. Depois de editar qualquer documento, gere de novo:

```bash
python tools/build_docs.py
```

## Por onde começar

| Se você quer… | Leia |
|---|---|
| Entender a ideia geral e como os arquivos se encaixam | [01 — Visão geral e arquitetura](01-visao-geral.md) |
| Saber que tipo de IA é esta (e o que ela não é) | [01 — Que tipo de IA é esta](01-visao-geral.md#que-tipo-de-ia-é-esta) |
| Rodar o projeto (navegador, VS Code, servidor) | [02 — Como rodar](02-como-rodar.md) |
| Saber o que a IA "vê" e o que ela consegue "fazer" | [03 — Sensores e ações](03-sensores-e-acoes.md) |
| Entender a rede neural (contas, pesos, saídas) | [04 — Rede neural](04-rede-neural.md) |
| Entender como as redes aprendem (algoritmo genético) | [05 — Neuroevolução](05-neuroevolucao.md) |
| Entender o treino: partidas, nota, turbo, reinício do jogo | [06 — Treino](06-treino.md) |
| Saber onde e como o treino é salvo | [07 — Salvar e carregar](07-persistencia.md) |
| Usar o painel e ler os gráficos | [08 — Painel e telemetria](08-painel-e-telemetria.md) |
| Ver os problemas encontrados e por que cada decisão foi tomada | [09 — Diário de decisões](09-diario-de-decisoes.md) |
| Consultar uma função específica | [10 — Referência do código](10-referencia-do-codigo.md) |
| Ver o Claude jogando pelo servidor MCP e o que se aprendeu com isso | [11 — Claude jogando (MCP)](11-claude-jogando-mcp.md) |
| Saber "como eu mudo X?", ver os parâmetros e as perguntas frequentes | [12 — Receitas e perguntas](12-receitas-e-perguntas.md) |
| Gravar suas partidas e treinar uma rede que imita você (TensorFlow.js) | [13 — Imitação com TensorFlow](13-imitacao-tensorflow.md) |
| Comparar modelos e saber qual é o melhor (e se a diferença é real) | [14 — Benchmark](14-benchmark.md) |
| Relembrar um termo | [Glossário](glossario.md) |

## Resumo em uma página

```mermaid
flowchart LR
    G["game.js<br/>(o jogo original)"] -->|estado: posições, vidas, pontos| S["Sensores<br/>getState() + getInputs()"]
    S -->|21 números entre 0 e 1| N["Rede neural<br/>21 → 6 → 6"]
    N -->|6 valores entre 0 e 1| A["Atuadores<br/>act()"]
    A -->|setas, tiro, especial| G
    T["Treino<br/>(training.js)"] -->|nota de cada nave| E["Evolução<br/>(evolution.js)"]
    E -->|nova geração de redes| N
    T <-->|training.json| P["server.py"]
```

1. **Sensores** — a cada frame, o estado do jogo vira **21 números entre 0 e 1** (altura e posição da nave,
   tiro e inimigo mais próximos, munição especial, espaço livre acima e abaixo, item coletável mais próximo e
   perigo iminente de tiros e inimigos, teto e chão à frente).
2. **Rede neural** — 21 entradas → 4 × 6 neurônios escondidos (4 camadas) → **6 saídas** (cima, baixo, esquerda, direita, tiro,
   especial). Saída acima do limite = tecla apertada.
3. **Neuroevolução** — 30 redes jogam; as melhores são copiadas, cruzadas e mutadas para formar a próxima geração.
   Ninguém escreve regras: o comportamento surge da seleção.
4. **Treino** — cada nave joga **as 8 fases**, cada uma do zero. Cada fase vale até 1: metade `pontos ÷ recorde da fase`,
   metade o progresso contra o chefe (o total vai de 0 a 8).
5. **Telemetria** — painel embaixo do jogo e ao lado com a rede ao vivo, evolução da nota, mapa de calor por fase,
   o que matou as naves e as notas da geração.

## Arquivos do projeto

| Arquivo | Papel |
|---|---|
| `game.js` | O jogo original (só 2 variáveis a mais, para a gravação) |
| `brain-rules.js` | Cérebro de regras escritas à mão — a "régua" para comparar com a rede |
| `brain-nn.js` | Entradas normalizadas e a rede neural |
| `brain-tf.js` | Rede TensorFlow.js que imita partidas gravadas ([13](13-imitacao-tensorflow.md)) |
| `evolution.js` | Algoritmo genético: genoma, seleção, cruzamento, mutação, limite e conserto de pesos |
| `training.js` | Ciclo do treino, nota, turbo, reinício do jogo, salvar/carregar |
| `benchmark.js`, `experiment.js`, `ai-benchmark.js` | Benchmark: compara modelos jogando as mesmas partidas nos workers; o experimento treina cada configuração do zero e compara ([14](14-benchmark.md)) |
| `training-eval.js`, `training-worker.js`, `training-pool.js` | Treino em paralelo: avalia várias naves ao mesmo tempo, cada uma num Web Worker ([06](06-treino.md#treino-em-paralelo-web-workers)) |
| `ai.js` | Sensores (`getState`), atuadores (`act`), o loop da IA e a gravação de partidas |
| `ai-panel.js` / `ai-panel.css` | Painel de controle à direita e todo o layout da página |
| `ai-telemetry.js` | Telemetria: progresso da geração, rede ao vivo e gráficos |
| `server.py` | Servidor local que serve o jogo e grava o treino em `training-data/` (com proteções contra outros sites) |
| `mcp-server/server.py` | Servidor MCP: deixa o Claude jogar pelo navegador sem janela ([11](11-claude-jogando-mcp.md)) |
| `.mcp.json` | Registra o servidor MCP no Claude Code |
| `.vscode/` | Configuração para rodar com F5 no VS Code |
| `tools/` | `build_docs.py` e o modelo da página que geram `docs/documentacao.html`; `clone_demos.py` (clonagem de comportamento) |
| `training-data/` | Treino salvo (`training.json`, `best-network.json`), backups `*-antes-*` e as demonstrações do Claude (`claude-demos.json`, `demo-network.json`) |
