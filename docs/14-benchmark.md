# 14 — Benchmark: qual é o melhor modelo?

A nota do treino **não serve para comparar modelos**. O benchmark existe para isso: cada modelo joga as **mesmas partidas**,
nos Web Workers ([06](06-treino.md#treino-em-paralelo-web-workers)), e todos são medidos pela **mesma régua**. O resultado
diz qual é melhor **e se a diferença é real** ou só sorte.

## Por que a nota do treino não compara

| Problema | O que acontece |
|---|---|
| **A régua se mexe** | A nota de cada fase é `pontos ÷ recorde da fase`. Quando uma geração bate o recorde, todas as notas mudam. Duas execuções com recordes diferentes não se comparam, nem a mesma execução em gerações distantes |
| **Cada nave joga uma vez** | A nota tem sorte. A melhor da geração tende a ser a que teve mais sorte, então a nota do `bestEver` é otimista |
| **Os inimigos mudam** | O jogo sorteia no carregamento o intervalo de tiro dos inimigos; cada sessão (e cada worker) tem o seu |
| **A nota mistura pontos e chefe** | Metade é pontos, metade é progresso contra o chefe. Para comparar, ajuda olhar as partes |

## Como funciona

1. **Guardar modelos.** Depois de treinar (de preferência cada treino com uma [configuração pronta](08-painel-e-telemetria.md)
   diferente), abra **Comparar modelos…** (seção *Benchmark · Modelos* do painel) e use **Guardar o melhor do treino…**. O modelo
   guarda o genoma e tudo o que ele precisava para jogar igual: tamanho da rede, peso das teclas, limite para apertar e
   recargas dos tiros. O melhor do treino de agora (**Treino atual**) já aparece na lista sem precisar guardar.
2. **Escolher e rodar.** Marque dois ou mais modelos, escolha as **partidas por modelo** (padrão 30, de 5 a 200) e clique em
   **Rodar benchmark**. Com o treino pausado: o benchmark usa os mesmos workers.
3. **Ler a tabela.**

```mermaid
flowchart LR
    M["Modelos escolhidos"] --> J["N partidas cada<br/>(sementes 1000 a 1000+N−1)"]
    J --> W["Workers<br/>evaluateGenome()"]
    W --> R["Régua do teste<br/>(maior pontuação por fase,<br/>entre todas as partidas)"]
    R --> S["Média, desvio, IC 95%,<br/>fases vencidas, chefe"]
    S --> V["Veredito contra o melhor"]
```

## O que a tabela mostra

| Coluna | Significado |
|---|---|
| **Nota (média ± IC 95%)** | média das notas (0 a 8) nas N partidas, com a metade da largura do intervalo de confiança de 95% (`t × desvio ÷ √N`, com `t` da distribuição t de Student: 2,05 com 30 partidas) |
| **Contra o melhor** | **melhor** = maior média; **empata com o melhor** = a diferença é menor que a incerteza das duas médias; **pior** = a diferença é maior que ela |
| **Fases vencidas (de 8)** | quantas fases o modelo vence, em média, por partida |
| **Chefe (soma, de 8)** | soma, nas 8 fases, do progresso médio contra o chefe (0 = nem chegou; 1 = matou) |
| **Por fase** | para cada fase: % de partidas vencidas e progresso médio contra o chefe. Passe o mouse: pontos médios e o que mais encerrou a fase sem vitória |

O veredito compara cada modelo só com o **melhor**: `diferença > t × √(erro_melhor² + erro_modelo²)`, com `erro = desvio ÷ √N`.
O `t` vem da distribuição t de Student (`tCritical()`), **não** do 1,96 da curva normal: com poucas amostras ele é muito maior
(12,7 com 2 treinos, 4,3 com 3, 2,05 com 30 partidas). Usar 1,96 com 2 treinos deixava o intervalo estreito demais e os
vereditos confiantes demais (foi um erro das primeiras versões; corrigido). É uma regra simples, boa para decidir se vale mais
partidas ou outro treino; não é um teste
estatístico completo.

**A régua é da tabela.** Os pontos de referência de cada fase são o maior valor visto em **todas as partidas de todos os
modelos** daquela rodada. Por isso as **notas só se comparam dentro da mesma tabela**. Entre tabelas diferentes, compare as
colunas que não dependem da régua (fases vencidas, chefe, % por fase), ou rode os modelos de novo juntos.

**Copiar tabela** coloca a tabela em Markdown na área de transferência (com as sementes usadas).

## O que torna o teste justo

- **Mesmas partidas.** A partida *i* de todo modelo usa a semente `1000 + i` (`BENCH_SEED_BASE`). A semente controla o
  `Math.random` do jogo durante a partida (explosões, inimigos de apoio) **e** sorteia de novo, para aquela partida, o
  intervalo de tiro de cada inimigo e o item de cada power-up (`rerollEnemyRandomness`). Assim as N partidas enfrentam inimigos
  com tempos de tiro diferentes, como em sessões diferentes do jogo original, e o modelo precisa aguentar a variação, não só
  um conjunto fixo. Sem isso, as 30 partidas ficavam quase iguais (medido: a mesma quantidade de frames em duas sementes diferentes) e o intervalo de
  confiança saía otimista demais.
- **Reprodutível.** Rodar de novo com os mesmos modelos dá **exatamente a mesma tabela**, em qualquer ordem dos modelos e
  qualquer que seja o worker que jogou cada partida. Dois modelos com o mesmo genoma dão números idênticos e empatam
  (conferido).
- **Cada nave começa do zero.** `evaluateGenome` solta todas as teclas no início: sem isso, as teclas que a nave anterior
  deixou apertadas moveriam a seguinte no primeiro frame e o resultado dependeria de quem jogou antes (foi um defeito real,
  achado nos testes; no treino antigo o efeito era pequeno demais para notar).
- **Cancelar vale.** Ao cancelar, contam só as partidas que **todos** os modelos terminaram (o mesmo número para cada um).

## Arquivos

| Arquivo | Papel |
|---|---|
| `benchmark.js` | biblioteca de modelos (`localStorage`, chave `ai-model-library`), `runBenchmark()`, médias, intervalo de confiança e `rankModels()`. Sem tela |
| `ai-benchmark.js` | a janela (`<dialog>`): lista de modelos, guardar, exportar, importar, progresso e tabelas |
| `experiment.js` | o experimento automático: `trainExperimentRun()`, `runExperimentTraining()`, `summarizeByPreset()`. Sem tela |
| `training-eval.js` | `evaluateGenome` com `config.seed` e `config.enemySeed` |

**Exportar** e **Importar** levam os modelos para outro navegador (arquivo `modelos-space-impact.json`). Só entram modelos
cujo genoma tem o tamanho certo para a rede que declaram.

## Experimento automático

Para responder "qual configuração é melhor?" sem treinar e guardar tudo à mão, a janela tem a seção **Experimento
automático**. Ela faz o roteiro inteiro:

1. **Escolha** as configurações (as de `TRAINING_PRESETS`: 1 × 6, 2 × 6, 4 × 6, 4 × 16 e 1 × 6 com população de 90),
   as **gerações por treino** (padrão 30) e os **treinos por configuração** (padrão 2).
2. **Rodar experimento** treina cada configuração **do zero**, pelo mesmo número de gerações, `treinos` vezes (primeiro
   o treino 1 de todas as configurações, depois o 2, e assim por diante). O melhor modelo de cada treino é guardado
   **assim que o treino termina**: cancelar no meio não perde o que já ficou pronto.
3. No fim roda o **benchmark** entre todos os modelos treinados e mostra, além das tabelas de sempre, a tabela
   **Por configuração**: a nota média dos treinos de cada configuração, com o intervalo de 95% calculado a partir da
   variação **entre os treinos** (`t × desvio ÷ √treinos`), as fases vencidas, o chefe e o **tempo por treino**.

**Por que mais de um treino por configuração.** Um treino só é uma amostra: a mesma configuração, com sementes diferentes,
chega a lugares diferentes. Só com 2 ou mais treinos dá para separar "essa configuração é melhor" de "esse treino teve
sorte". Com 1 treino, a tabela avisa **"sem como separar (1 treino)"**.

**Isolado do treino ao vivo.** O experimento tem população, recordes e semente próprios (`experiment.js`) e **não usa**
`training`, `resetTraining()` nem `applyTrainingPreset()` (que apagaria o `training.json`). Os únicos valores de fora que
ele toca são as variáveis da rede (`HIDDEN_*`, `POPULATION_SIZE`, mutação), por um instante e dentro de `withPreset()`,
restauradas logo depois (conferido). Nada é salvo em disco; só a biblioteca de modelos do navegador recebe os modelos.
A evolução é a mesma do treino (`createPopulation`, `nextGeneration`, os recordes que sobem, a nota `balancedFitness`).

**Reprodutível.** A população inicial, a evolução e cada nave usam sementes derivadas do número do treino, da geração e da
posição da nave. Repetir o mesmo experimento dá **os mesmos genomas** (conferido), em qualquer ordem de chegada dos workers.
Os inimigos são os dos workers, iguais para todas as configurações.

**Quanto demora.** Mediu-se (30 naves, rede 1 × 6 a 2 × 6, começo do treino): ~1 a 2 s por geração, e o tempo cresce quando
as naves passam a sobreviver mais e quando a população é maior (90 naves ≈ 3 vezes). Um experimento de 5 configurações ×
2 treinos × 30 gerações é da ordem de dezenas de minutos. A barra de progresso mostra o tempo que falta, e o painel pede
confirmação antes de começar.

**Com poucas gerações, os modelos se parecem.** No teste curto (3 gerações) dois treinos diferentes de 2 × 6, com os 216
pesos diferentes, convergiram para a mesma estratégia simples (segurar cima, esquerda, direita e tiro) e deram a mesma nota.
É o esperado no começo da evolução; use 30 gerações ou mais para o experimento ter sentido.

## Primeiro experimento (resultado)

Rodado em 01/12/2026, pelo próprio experimento automático: **5 configurações × 2 treinos × 30 gerações**, depois
**30 partidas por modelo**. 8 workers; 23 minutos no total (22 de treino, 1 de benchmark). Mutação 10% com força 0,5 em
todas; peso das teclas e limite do painel na época.

**Por configuração** (média dos 2 treinos; IC 95% a partir da variação entre os treinos, com `t` = 12,7 para 2 treinos):

| # | Configuração | Pesos | Nota (2 treinos) | Média ± IC 95% | Contra a melhor | Fases vencidas | Chefe (soma) | Tempo por treino |
|---|---|---|---|---|---|---|---|---|
| 1 | 1 × 6 · pop. 90 | 174 | 3,54 · 3,84 | 3,69 ± 1,88 | melhor | 2,30 | 2,72 | 4 min 38 s |
| 2 | 4 × 16 | 1270 | 3,64 · 3,71 | 3,67 ± 0,44 | empata | 2,50 | 3,00 | 2 min 11 s |
| 3 | 4 × 6 | 300 | 3,56 · 3,56 | 3,56 ± 0,00 | empata | 2,43 | 2,96 | 1 min 27 s |
| 4 | 1 × 6 (original) | 174 | 3,53 · 3,55 | 3,54 ± 0,13 | empata | 2,42 | 2,94 | 1 min 19 s |
| 5 | 2 × 6 | 216 | 2,72 · 3,57 | 3,14 ± 5,40 | empata | 1,98 | 2,30 | 1 min 24 s |

**O que o experimento mostra**

1. **Este experimento não separa as configurações.** Todas empatam com a melhor: as diferenças (3,54 a
   3,69) são menores que a incerteza. Quantas camadas ou neurônios a rede tem **não fez diferença** em 30 gerações.
2. **Mais população custa caro e não pagou.** A população de 90 foi 3,5 vezes mais lenta que a original e ficou 0,15 acima
   (dentro do intervalo). Se o objetivo é nota por minuto, a original e a 4 × 6 são as mais baratas.
3. **A variação entre treinos pode ser grande.** O 2 × 6 teve um treino de 3,57 e outro de 2,72 (1,83 fases vencidas): é
   exatamente o que um treino só esconderia, e por isso o experimento repete cada configuração.
4. **A nota do treino costuma ser maior que a do benchmark.** Em 9 dos 10 modelos a nota do treino passou a do benchmark
   (média de +0,34, até +0,96: 4 × 6, treino 1, foi de 4,34 para 3,56); em 1 ficou 0,10 abaixo. A diferença mistura sorte da
   nave escolhida e régua do treino (que sobe) com a régua do teste. Escolher modelo pela nota do treino superestimaria a
   maioria e poderia inverter a ordem.
5. **A causa de tudo estar igual: quase todos os modelos jogam do mesmo jeito.** Em uma partida de conferência, a maioria
   apertou **cima, esquerda e tiro em 100% dos frames**: a nave fica parada no canto superior esquerdo atirando sem parar
   (vence as fases 1, 3 e 7). É por isso que modelos de configurações diferentes deram os mesmos números (2,43 fases e 2,96
   de chefe). As redes **não estão usando os sensores** para reagir; as variações vêm de poucos modelos que aprenderam algo
   a mais (o 4 × 16 e o 1 × 6 com população de 90, treino 2).

**Conclusão.** Neste ponto, o gargalo não é o tamanho da rede nem da população: é o **ambiente de treino** (a nota, os
sensores e o número de gerações), que deixa uma estratégia simples de canto "boa o suficiente" e as redes presas nela. Mexer
na rede antes de resolver isso não deve ajudar. As configurações só se separariam com redes que **de fato reagem** ao jogo.

**Limites deste resultado.** 2 treinos por configuração é pouco (o IC da 2 × 6 é ± 5,4); 30 gerações é pouco; os inimigos são
os dos workers. Foi uma única rodada em uma única máquina. As notas são reproduzíveis (mesma semente, mesmo resultado); o
tempo por treino depende da máquina.

## Segundo experimento: quebrar a estratégia fixa

**Pergunta.** O primeiro experimento mostrou os modelos presos na estratégia do canto ([09](09-diario-de-decisoes.md#os-sensores-avisavam-a-rede-ignorava-diagnóstico)).
Dá para tirá-los de lá mudando **como** o treino evolui, sem mexer nos sensores?

**Como.** O experimento ganhou **variantes** (`EXPERIMENT_VARIANTS`, em `experiment.js`; ainda sem botão na janela, usadas
pelo código): cada uma muda só o treino do experimento, e o resultado continua sendo medido pelo benchmark normal, **sem** a
penalidade. Rodado em 01/12/2026: 3 variantes × 2 configurações (1 × 6 e 4 × 16) × 2 treinos × 30 gerações, mais a linha de
base do primeiro experimento, tudo comparado em **30 partidas por modelo** (20 minutos de treino e 1 de benchmark).

| Variante | O que muda |
|---|---|
| **Mutação maior** | taxa 20% (antes 10%) e força 0,8 (antes 0,5): mais exploração |
| **Imigrantes 20%** | a cada geração, 20% da população (fora as elites) é trocada por redes aleatórias |
| **Penaliza movimento fixo** | a nota de cada fase é multiplicada por `1 − 0,5 × (1 − min(1, variedade ÷ 0,15))`, onde a *variedade de movimento* (`movementVariety`) é, para as 4 teclas de movimento, o quão perto de "metade do tempo apertada" elas ficaram (sempre apertada ou sempre solta = 0). Castiga segurar as mesmas teclas o tempo todo |

**Resultado** (média dos 2 treinos; IC 95% com `t` = 12,7):

| Variante · configuração | Notas (2 treinos) | Média ± IC 95% | Fases vencidas | Chefe (soma) | Contra o melhor |
|---|---|---|---|---|---|
| Imigrantes 20% · 4 × 16 | 3,26 · 3,18 | 3,22 ± 0,50 | 2,00 | 2,51 | melhor |
| Base · 4 × 16 | 3,05 · 3,12 | 3,08 ± 0,47 | 2,50 | 3,00 | empata |
| Mutação maior · 4 × 16 | 2,93 · 3,07 | 3,00 ± 0,92 | 2,28 | 2,89 | empata |
| Base · 1 × 6 | 2,97 · 2,99 | 2,98 ± 0,09 | 2,42 | 2,94 | empata |
| Mutação maior · 1 × 6 | 2,91 · 3,04 | 2,98 ± 0,85 | 2,40 | 2,90 | empata |
| Penaliza movimento · 1 × 6 | 2,64 · 3,17 | 2,91 ± 3,41 | 2,37 | 2,86 | empata |
| Penaliza movimento · 4 × 16 | 2,63 · 3,00 | 2,81 ± 2,33 | 2,30 | 2,78 | empata |
| Imigrantes 20% · 1 × 6 | 2,60 · 3,00 | 2,80 ± 2,56 | 2,28 | 2,76 | empata |

(As notas desta tabela usam a régua dela: a base aparece com ~3,0 aqui e ~3,5 no primeiro experimento porque os modelos
comparados são outros. Compare só dentro da tabela.)

**Comportamento** (uma partida de conferência por modelo, 4 modelos por variante):

| Variante | Modelos presos no canto (↑ e ← em ≥ 90% dos frames) | Variedade de movimento média |
|---|---|---|
| Base | 2 de 4 | 0,04 |
| Mutação maior | 3 de 4 | 0,06 |
| Imigrantes 20% | 2 de 4 | 0,11 |
| **Penaliza movimento fixo** | **0 de 4** | **0,17** |

**O que se conclui**

1. **Nenhuma intervenção melhorou o resultado real.** Todas empatam com a melhor (com o `t` certo, todos os intervalos
   são largos). As fases vencidas continuam entre 2,0 e 2,5 de 8 em todas.
2. **A penalidade de movimento fez o que devia, e não adiantou.** Ela tirou os 4 modelos do canto e quadruplicou a variedade
   de movimento, mas a nota real não subiu (2,8 a 2,9 contra 3,0 a 3,1 da base). Mover-se mais **sem usar os sensores para
   desviar** não ajuda: as redes continuam sem relacionar o que veem com o que fazem.
3. **Sair do canto não é o gargalo.** O que falta é a rede aprender a **reagir** ao que os sensores mostram. Mutação maior e
   imigrantes não resolveram isso em 30 gerações; as próximas ideias são outras (por exemplo mais gerações, outra forma de
   aprender como o aprendizado supervisionado com o TensorFlow, ou sensores que facilitem a decisão).

**Limites.** 2 treinos por variante, 30 gerações, uma rodada. Com `t` = 12,7 um intervalo de ± 0,5 a ± 3,4 só separa
diferenças muito grandes; para separar diferenças pequenas é preciso mais treinos por variante (5 ou mais).

## Como escolher o melhor de verdade

1. Use o **experimento automático** (acima), ou treine **cada configuração** pelo mesmo número de gerações e guarde o melhor modelo de cada uma.
2. Repita cada configuração 2 ou 3 vezes (o resultado de um treino só é uma amostra).
3. Rode o benchmark com **30 partidas ou mais** e olhe, nesta ordem: o veredito; as **fases vencidas** e o **chefe** (não
   dependem da régua); a nota.
4. Se dois modelos **empatam**, fique com o **menor** (treina mais rápido) ou aumente as partidas para separar.
5. Não conclua nada de uma diferença menor que o IC.

## Limites

- **Mede o resultado do treino, não a velocidade de aprendizado.** O benchmark compara o **melhor genoma** no fim de um
  número fixo de gerações. A tabela traz o tempo por treino, mas não a curva de aprendizado geração a geração.
- **Os inimigos são os do worker**, com tempos de tiro sorteados por partida. Não valem para o modo TensorFlow nem para o
  DQN, que têm outro cérebro (a lógica do benchmark só entende a rede da evolução).
- **No benchmark simples, a variação medida é a das partidas** (tempos de tiro, explosões, inimigos de apoio). A variação
  entre treinos da mesma configuração só aparece no experimento (ou guardando vários modelos de cada uma).
- **Precisa de Web Workers** e do treino pausado.
