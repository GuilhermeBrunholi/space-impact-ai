# 06 — Treino

O treino (`training.js`) é o que liga tudo: faz cada nave da população jogar, calcula a nota, chama a evolução e
salva o resultado.

## O ciclo completo

```mermaid
flowchart TB
    start([Iniciar treino]) --> load[loadIndividual:<br/>rede da nave i, fase 1]
    load --> run[startLevelRun:<br/>resetGame na fase atual]
    run --> play[Joga frame a frame<br/>runTrainingFrame]
    play --> over{levelOver?}
    over -->|não| play
    over -->|sim| fin[finishLevel:<br/>guarda pontos e como terminou]
    fin --> more{fase ≤ 8?}
    more -->|sim| run
    more -->|não| next{última nave<br/>da geração?}
    next -->|não| load
    next -->|sim| gen[endGeneration:<br/>recordes, notas, telemetria,<br/>nextGeneration, salvar]
    gen --> load
```

- Cada **nave** (indivíduo) joga **as 8 fases**, uma de cada vez.
- Cada **fase começa do zero**: 4 vidas, 0 pontos, míssil × 3 (`resetGame(fase)`). Ir mal numa fase não atrapalha a
  próxima — a nave precisa jogar bem em todas.
- Quando as 30 naves terminam, `endGeneration()` calcula as notas oficiais, registra a telemetria, cria a próxima
  geração e salva tudo.

## Quando uma fase termina — `levelOver()`

| Condição | Por quê |
|---|---|
| Perdeu a **primeira vida** | Morrer custa todos os pontos que a nave ainda faria — ela aprende a não morrer. E acelera o treino. |
| `gameOver` | Segurança (não deveria acontecer antes da primeira vida) |
| Chefe morto (`currentLevel.levelComplete`) | A fase foi vencida |
| 150 s de **jogo** (`MAX_LEVEL_SECONDS`) | Evita naves que ficam vivas sem fazer nada para sempre |

O tempo é contado em **frames do jogo** (`training.episodeFrames`), não no relógio — 150 s são sempre 9.000 frames,
em qualquer velocidade.

## Como uma fase termina e o que matou

Para a telemetria, cada fase guarda **como** terminou (`END_REASONS`):

| Código | No painel | Significado |
|---|---|---|
| `cleared` | venceu o chefe | `levelComplete` |
| `timeout` | tempo esgotado | chegou a 150 s |
| `terrain` | terreno | morreu encostando no cenário |
| `enemy` | inimigo | morreu batendo num inimigo comum |
| `boss` | chefe | morreu batendo no chefe |
| `shot` | tiro | morreu atingida por um tiro |

O `game.js` só tira a vida, sem dizer o motivo. Para descobrir, `training.js` **envolve** o método do jogo:

```js
const originalPlayerDead = Level.prototype.playerDead;
Level.prototype.playerDead = function () {
    lastDeathCause = deathCause(this);   // no instante da morte, no que a nave estava encostando?
    originalPlayerDead.call(this);       // e depois faz o que o jogo sempre fez
};
```

`deathCause()` testa, nessa ordem, colisão da hitbox da nave com: terreno → hitboxes do chefe → inimigos comuns; se
nada bate, foi um tiro. Funciona porque, no momento em que o jogo chama `playerDead()`, o objeto que matou ainda está
nas listas (o jogo só remove os objetos marcados como `delete` no fim do frame).

## A nota (fitness) — versão 4

### A ideia

```
nota da fase = ½ × (pontos na fase ÷ recorde da fase) + ½ × progresso contra o chefe
nota da nave = Σ nota da fase                              para as 8 fases
```

- cada fase vale **até 1** (`POINTS_SHARE` = ½ pontos, ½ chefe); a nota vai de **0 a 8**;
- **recorde** = a maior pontuação já vista naquela fase (`training.levelRecords`). Ele só sobe e é a "régua";
- os pontos de cada fase incluem um **desempate** de 0,1 ponto por segundo vivo (`SURVIVAL_POINTS_PER_SECOND`).

### O progresso contra o chefe

Só se passa a fase **matando o chefe** (`levelComplete` só vira `true` quando ele morre). Mas os pontos sozinhos não
distinguem "morreu antes do chefe" de "chegou nele e não conseguiu vencer": as redes aleatórias nunca chegavam à
vitória, então não havia caminho gradual até ela. O progresso (`bossProgress()`) vale:

| Situação | Progresso |
|---|---|
| nem chegou ao chefe | 0 |
| chegou vivo | 0,3 (`BOSS_REACHED`) |
| tirou vida dele | 0,3 + 0,65 × (fração de vida tirada), até 0,95 (`BOSS_DAMAGE_MAX`) |
| matou | 1 |

`trackBoss()` roda a cada frame: guarda a vida do chefe quando ele aparece (`bossMaxHp`) e a vida atual (`bossHp`).
O progresso de cada fase fica em `levelBoss` (por nave) e também em `bestEver`.

### Por que não somar os pontos

Era assim na versão 2, e as fases ficavam desiguais: a fase 7 rende ~2.000 pontos, a fase 5 rende ~100. Aprender a
fase 5 inteira valia menos que a sorte na fase 7, então a evolução simplesmente ignorava as fases difíceis. A
telemetria mostrou isso: as 30 naves morriam no terreno das fases 5 e 6, geração após geração. Com a divisão pelo
recorde, ir de 0 a 100 numa fase cujo recorde é 100 vale tanto quanto ir de 0 a 2.000 na fase 7.

### Detalhes que importam

- **A régua é a mesma para a geração inteira.** As notas oficiais só são calculadas em `endGeneration()`, **depois**
  de os recordes subirem com o que a geração fez. Se fossem calculadas durante, a primeira nave seria medida por uma
  régua mais fácil que a última.
- **Piso de 10 no recorde** (`MIN_LEVEL_RECORD`). Numa fase em que ninguém pontua, o recorde seria ~0 e sobreviver
  1 segundo a mais valeria uma fase inteira — puro ruído. Com o piso, 10 pontos (ou 100 s vivo) já valem 1. Na prática:
  matar **um único inimigo** numa fase sem recorde vale quase uma fase inteira — um prêmio enorme para quem descobrir.
- **Cada fase é limitada a 1** (`Math.min(1, …)`): passar do recorde não dá mais que 1.
- **A nota pode cair sem a rede piorar**: quando um recorde sobe, a régua fica mais exigente para todos.
- A **melhor de todas** (`bestEver`) também é medida de novo pelos recordes atuais a cada geração, para a comparação
  ser justa. Uma `bestEver` de treino anterior à versão 4 não tem `levelBoss`: fica com nota `-Infinity` (dá para
  assisti-la, mas qualquer nave nova a supera).
- Durante a partida, "nota atual" no painel é uma **prévia** com os recordes de agora (`currentFitness()`).

### Histórico das versões da nota

| Versão | Fórmula | Problema que levou à próxima |
|---|---|---|
| 1 | pontos + 1 por segundo vivo, numa partida contínua a partir da fase 1 (até 180 s) | 180 s não chegavam à fase 5; tempo vivo premiava fugir |
| 2 | soma dos pontos nas 8 fases, cada uma do zero | fases que rendem muito dominavam a nota |
| 3 | soma de pontos ÷ recorde por fase | pontos não distinguem "morreu antes do chefe" de "chegou nele e perdeu" |
| 4 (atual) | ½ pontos ÷ recorde + ½ progresso contra o chefe, por fase | — |

Ao carregar um treino de outra versão, os pesos são mantidos, os recordes são reconstruídos a partir do que foi
registrado (melhor nave e telemetria), e o gráfico de evolução recomeça (notas de escalas diferentes não se comparam).

## Reiniciar o jogo sem recarregar a página — `resetGame()`

O jogo original cria **todos os inimigos de todas as fases uma única vez**, quando o `game.js` carrega, e os altera
durante a partida (posição, vida, `delete`). Por isso o jogo original recarrega a página para jogar de novo. O treino
precisa de milhares de partidas, então:

1. Ao carregar, `training.js` tira uma **cópia intacta** de todas as ondas (`pristineWaves`).
2. A cada partida, `restoreEnemies()` entrega **cópias novas** dessas cópias para o jogo.

A cópia é feita por `cloneGameObject()`, uma cópia profunda que:

- **mantém a classe** de cada objeto (`Object.create(Object.getPrototypeOf(value))`) — um `Meteor` continua `Meteor`,
  com seus métodos;
- **não copia imagens** (`HTMLImageElement` é compartilhado);
- aguenta **referências circulares** (o mapa `seen`).

Depois, `resetGame()` zera vidas, pontos, especial, tira o jogo da pausa e cria `new Level(fase, escura?)`. A fase
antiga é desativada (`currentLevel.active = false`) porque cada `Level` registra seus próprios ouvintes de teclado
na janela, e os antigos ignoram teclas quando a fase não está ativa.

As fases 1, 5 e 6 têm fundo escuro (`isDarkLevel`), as mesmas cores que o jogo usa ao passar de fase.

## Velocidade e turbo

O treino roda **vários frames do jogo por quadro da tela**. Para cada frame extra, `runTrainingFrame()` limpa os
canvas e chama `currentLevel.update(FRAME_MS)` — o mesmo que o `animate()` do jogo faz — e depois `aiStep()`.

| Modo | Quantos frames por quadro da tela | Medido |
|---|---|---|
| Velocidade (slider 1–30) | número fixo | no máximo 30 × 60 = 1.800 frames/s |
| **Turbo** | o máximo que couber em ~75% do intervalo entre quadros, **sem desenhar** os extras | ~43.000 frames/s numa tela de 60 Hz (ver abaixo) |

Por que o turbo é tão mais rápido: medido no navegador, o jogo roda ~11 mil frames/s desenhando e ~35 mil **sem
desenhar** — desenhar é o que mais pesa. O turbo:

1. calcula o orçamento: 75% do intervalo desde o último quadro (`TURBO_SHARE`), entre 12 e 50 ms. A 60 Hz isso dá
   ~12 ms; se a tela estiver lenta, o orçamento cresce junto (até 50 ms, para os botões continuarem respondendo);
2. **desliga o desenho** trocando os métodos de desenho dos dois canvas por funções vazias (`setDrawing(false)`):

   ```js
   ctx[method] = doNothing;   // um método próprio do objeto esconde o do protótipo
   delete ctx[method];        // apagar devolve o original
   ```

   Isso só funciona porque o jogo usa apenas métodos de desenho que não devolvem nada (`drawImage`, `fillRect`,
   `fillText`, `arc`…) — foi conferido no código antes;
3. roda frames até estourar o orçamento; ao terminar uma fase, continua direto para a próxima;
4. religa o desenho num `finally` — mesmo se der erro, o jogo volta a desenhar.

A tela continua mostrando um frame por quadro (o que o `animate()` desenha), então dá para acompanhar.

## Treino em paralelo (Web Workers)

O turbo já não desenha, mas continua rodando **uma nave por vez numa thread só**. As naves de uma geração, porém, são
independentes: cada uma joga as 8 fases sozinha, e as notas só se juntam no fim da geração (`endGeneration()`, que
calcula recordes e notas e cria a próxima geração). Por isso o treino pode avaliar **várias naves ao mesmo tempo**, uma
em cada Web Worker. É a opção **Treinar em paralelo (workers)** do painel, ligada por padrão.

```mermaid
flowchart LR
    P["Página<br/>training-pool.js"] -->|"genoma + configuração"| W1["Worker 1<br/>evaluateGenome()"]
    P -->|"genoma + configuração"| W2["Worker 2"]
    P -->|"..."| WN["Worker N"]
    W1 -->|"notas por fase, mortes, chefe"| P
    W2 --> P
    WN --> P
    P -->|"todas avaliadas"| E["endGeneration()<br/>(training.js, igual a sempre)"]
```

**Arquivos**

| Arquivo | Papel |
|---|---|
| `training-eval.js` | `evaluateGenome(genome, config)`: joga as 8 fases de **uma** nave e devolve `levelScores`, `levelEnds`, `levelBoss` e o uso das teclas. É a mesma conta do laço do treino (`runTrainingFrame` + `finishLevel`), sem estado de população. Carregado na página **e** no worker |
| `training-worker.js` | o worker: monta um "DOM de mentira" e carrega o `game.js`, `brain-nn.js`, `evolution.js`, `training.js`, `ai.js` e `training-eval.js` com `importScripts` |
| `training-pool.js` | na página: `EvaluationPool` (fila de naves e N workers), `runParallelTraining()` (o laço de gerações), `cancelParallelTraining()` e `runParallelDisplayFrame()` |

**Como o jogo roda dentro do worker.** O `game.js` foi escrito para uma página: procura canvas, botões e imagens no
`document`. Um worker não tem `document`, então o `training-worker.js` cria só o que o jogo toca no carregamento: um
`document.getElementById` que devolve elementos de mentira, uma classe `Image` vazia e um contexto de canvas (um
`Proxy`) que **aceita qualquer método de desenho e não faz nada**. O jogo, a rede e a IA são os mesmos arquivos da
página; só o `document` é falso. O `game.js` não foi alterado. No `training.js`, só o fim mudou: dentro do worker ele
não carrega o treino salvo (`IS_TRAINING_WORKER`).

**O que a página faz.** `runParallelTraining()` manda para o pool o genoma de cada nave ainda não avaliada junto com a
configuração do painel (neurônios, camadas, peso das teclas, limite para apertar, tempos de recarga dos tiros). Quando
chega a nota de uma nave, ela é guardada (`individual.evaluated`), `training.index` conta quantas já terminaram e o
card de geração se atualiza. Quando todas terminam, chama `endGeneration()` e começa a próxima. Na tela, o jogo mostra a
**melhor nave jogando** (`runParallelDisplayFrame()`): o treino em si acontece nos workers.

**Cada nave começa do zero.** `evaluateGenome` solta todas as teclas no início, para o resultado não depender da nave que jogou antes no mesmo worker. Com `config.enemySeed` (só o [benchmark](14-benchmark.md) usa), a partida sorteia de novo o intervalo de tiro dos inimigos e o item dos power-ups, e restaura os valores do treino no fim.

**Quantos workers.** `núcleos − 1` (um fica livre para a tela), no máximo 8 (`parallelWorkerCount()`).

**Pausar e retomar.** Pausar tira da fila as naves que ainda não começaram; as que já estão num worker terminam e a
nota delas fica guardada. Ao retomar, só as que faltam são avaliadas. Zerar o treino ou mudar o tamanho da rede
(neurônios, camadas ou configuração pronta) sobe `training.epoch`, e os resultados das naves que estavam jogando são
descartados. O modo (paralelo ou em sequência) só muda com o treino parado.

**Inimigos iguais para todos os workers.** O jogo sorteia com `Math.random` no **carregamento**: o intervalo de tiro de
cada inimigo (`fireInteval`), o de animação (`spriteInterval`) e o item de cada power-up (`randomize`, `powerup`). Esses
valores ficam guardados na cópia intacta das ondas (`pristineWaves`) e valem para a sessão. Se cada worker sorteasse os
seus, a nota de uma nave dependeria de qual worker a avaliou (medido: as fases de terreno deram notas diferentes).
Por isso o worker carrega o jogo com uma **semente fixa** (`WORKER_LOAD_SEED`), e os 8 workers têm exatamente os mesmos
inimigos. Consequência: no modo paralelo os inimigos são os do worker, que podem diferir dos da página (que sorteou
os seus ao abrir). O que importa para a comparação é que sejam iguais para todas as naves da geração.

**Conferência.** Mesma nave e mesma semente de `Math.random` dão **o mesmo resultado, bit a bit**, no worker, na página e no laço antigo do treino:

| Comparação | Casos | Resultado |
|---|---|---|
| worker × `evaluateGenome` na página (mesmos inimigos) | 6 naves, 2 sementes | idênticos (notas, mortes, chefe, teclas) |
| mesma nave em dois workers diferentes | 1 | idêntico |
| `runTrainingFrame` + `finishLevel` (laço antigo) × `evaluateGenome` | 6 naves | idênticos |
| inimigos sorteados nos 8 workers | 8 | idênticos entre si (diferentes dos da página, até a página copiar os do worker) |

(No laço antigo, o jogo real roda um frame do `animate()` antes de **cada** chamada de `runTrainingFrame()`; o teste
reproduz isso.)

**Velocidade medida** (rede 1 × 6, população de 90, 12 núcleos lógicos, 8 workers; treino real, só na memória):

| Modo | Frames do jogo por segundo | Uma geração de 90 naves |
|---|---|---|
| Turbo, em sequência (60 Hz simulados) | ~43.000 | — |
| **Paralelo, 8 workers** | **~180.000 a 210.000** | ~12 s |

Cerca de 4,5 vezes mais rápido. Cada worker avalia uma nave em ~70 ms; sem desenho e sem a tela. O ganho vem de usar
vários núcleos, e por isso depende da máquina: com 2 núcleos há só 1 worker e o ganho é pequeno. Se o navegador não
tiver `Worker`, ou se algum worker falhar ao subir, o treino volta sozinho ao modo em sequência (uma mensagem aparece
no painel).

**Limites.** A tela não mostra as naves que estão sendo treinadas, só a melhor jogando. O turbo e a velocidade não valem
no modo paralelo. O DQN e o modo TensorFlow não usam workers.

### Medição recente (neste notebook)

Medido chamando o `runTrainingFrame()` de verdade, uma vez a cada 16,7 ms (simulando uma tela de 60 Hz), por 8 s, com o
turbo ligado, rede 1 × 6 e população de 90:

| O que | Resultado |
|---|---|
| Frames do jogo por segundo | **~43.000** (719 frames por quadro da tela, ~17 µs por frame) |
| Mesmo passo (simulação + IA + contagens) sem o laço do treino, por fase | ~100.000 frames/s sem desenhar; ~32.000 desenhando (3× mais lento) |
| `predict()` da rede, por frame | 0,7 µs (1 × 6), 1,3 µs (4 × 6), 3,0 µs (4 × 16) |
| `getState()` + `getInputs()` | ~1,1 µs |
| Desenho do primeiro frame do quadro (`animate()`) | ~31 µs, cerca de 0,3% do orçamento: não vale a pena cortar |

O número do doc (~18.000) era mais antigo e vale só como ordem de grandeza: depende da máquina e do navegador. Para ver
o seu, deixe o treino em turbo e leia o card **fps** na telemetria. Redes maiores custam pouco por frame (4 × 16 soma
~25%); o grosso do tempo é a própria simulação do jogo.

**Mantenha a aba visível**: com a aba escondida, o navegador reduz o `requestAnimationFrame` para ~1 por segundo, e
o treino cai junto.

## Controles do treino

| Função | Botão no painel | O que faz |
|---|---|---|
| `startTraining()` | Iniciar treino | espera o treino salvo carregar, cria a população se não houver, liga o modo Rede e recomeça a nave atual da fase 1 |
| `stopTraining()` | Pausar treino | para no meio; ao retomar, a nave atual recomeça (para a nota ser justa) |
| `watchBest()` | Assistir a melhor | para o treino e coloca a `bestEver` para jogar a partir da fase escolhida |
| `exportBest()` | Copiar melhor | copia a rede da melhor em JSON (área de transferência e console) |
| `resetTraining()` | Zerar treino | volta para a geração 1 e apaga o treino salvo |
| `selectLevel(n)` | 1 … 8 | fase inicial para jogar e assistir (o treino sempre passa pelas 8) |

## Telemetria coletada durante o treino

| Dado | Onde fica | Para quê |
|---|---|---|
| Pontos e fim de cada fase da nave atual | `training.levelScores`, `training.levelEnds` | card "geração em andamento" |
| Frames em que cada tecla ficou apertada | `training.actionFrames`, `actionTotal` | barras "teclas apertadas" |
| Tempo real da geração | `training.generationMs` | "tempo" e "falta" |
| Frames por segundo | `trainingFramesPerSecond` | "frames/s" |
| Por geração: melhor/média (nota e pontos), melhor e média por fase, fins por fase, segundos | `training.history[]` | gráficos |
| Notas da última geração | `training.lastScores` | gráfico de barras |
