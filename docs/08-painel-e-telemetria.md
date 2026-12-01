# 08 — Painel e telemetria

A interface tem duas partes:

- **Painel da IA** (coluna da direita, `ai-panel.js`) — os **controles**.
- **Telemetria** (embaixo do jogo e na coluna do meio, `ai-telemetry.js`) — o que está **acontecendo** no treino.

Ambos se atualizam a cada 100 ms (`PANEL_REFRESH_MS`).

## Painel da IA

### Quem controla

`Você` / `Regras` / `Rede` / `Rede TensorFlow (imitação)` — troca o cérebro (`setBrainMode`). Sair de `Rede` pausa o
treino; ir para `Você` solta as teclas que a IA estava segurando.

As seções abaixo têm o atributo `data-modes` e **só aparecem nos modos listados** (`refreshPanel` esconde as outras):

| Seção | Aparece em |
|---|---|
| Gravação (você jogando) | Você |
| Treino (imitação) | Rede TensorFlow |
| Treino (neuroevolução) | Rede |
| Nave da IA | Regras, Rede, Rede TensorFlow |
| Rede e parâmetros | Rede |
| Quem controla, Jogo | sempre |

### Gravação (você jogando)

| Controle | O que faz |
|---|---|
| Gravar partidas | liga a gravação de frames (`recordingEnabled`) |
| Baixar gravação | baixa um `recording-….json` com os frames |
| Limpar gravação | esvazia `recordedFrames` |
| Frames gravados | quantos frames já estão na memória |

### Treino (imitação)

**Gravações (.json)** escolhe os arquivos, **Treinar** ajusta a rede e a linha de status mostra o progresso, com o
gráfico de loss logo abaixo. Detalhes em [13](13-imitacao-tensorflow.md).

### Treino (neuroevolução)

| Controle | O que faz |
|---|---|
| Iniciar / Pausar treino | liga e desliga o treino (ver [06](06-treino.md#controles-do-treino)) |
| Assistir a melhor | a melhor nave de todas joga, a partir da fase inicial escolhida |
| Copiar melhor | copia a rede da melhor em JSON |
| Zerar treino | volta à geração 1 e apaga o arquivo salvo |
| Turbo | roda o máximo de frames possível sem desenhar os extras (~10× mais rápido) |
| Velocidade sem turbo | 1 a 30 frames do jogo por quadro da tela (desativado com o turbo ligado) |
| Melhor nota até agora | nota (0 a 8), geração em que apareceu e pontos por fase |
| Salvo em | arquivo ou `localStorage` |

### Jogo

Fase, vidas e pontos atuais; arma especial equipada e munição; e os botões **1–8** da **fase inicial** — para jogar
e para "Assistir a melhor". O treino ignora essa escolha e sempre passa pelas 8 fases.

### Nave da IA

| Controle | Variável | Faixa | Efeito |
|---|---|---|---|
| Intervalo entre tiros | `fireCooldown` | 50 – 1000 ms | ritmo máximo de tiro (vale para Regras, Rede e Rede TensorFlow) |

### Rede e parâmetros

**Treinar em paralelo (workers)** (em *Treino · Evolução*, ligada por padrão): avalia várias naves ao mesmo tempo, cada uma num Web Worker, e a tela mostra a melhor nave jogando. A escolha fica salva e só muda com o treino parado; com ela ligada, o turbo e a velocidade ficam desativados. No card de geração, "nave" passa a contar as que já terminaram, e "fase" e "nota atual" aparecem como "-" (não há uma nave atual). Ver [06](06-treino.md#treino-em-paralelo-web-workers).

**Comparar modelos…** (seção *Benchmark · Modelos*): abre a janela do benchmark, que guarda o melhor modelo de cada treino e compara vários jogando as mesmas partidas, com média, intervalo de confiança e veredito. Ver [14](14-benchmark.md).

**Configuração pronta** (seletor + **Aplicar e zerar o treino**): troca camadas escondidas, neurônios, tamanho da
população e mutação de uma vez e **recomeça o treino do zero**, para comparar o desempenho de redes diferentes de forma
justa (mesmo número de gerações, mesma mutação). Pede confirmação, porque apaga o treino atual, inclusive o
`training.json`: copie-o antes se quiser guardá-lo. Não começa a treinar sozinha; é só clicar em **Iniciar treino**.
As configurações estão em `TRAINING_PRESETS` (`training.js`):

| Configuração | Camadas × neurônios | Pesos | População |
|---|---|---|---|
| Original | 1 × 6 | 174 | 30 |
| 2 camadas × 6 | 2 × 6 | 216 | 30 |
| 4 camadas × 6 | 4 × 6 | 300 | 30 |
| 4 camadas × 16 | 4 × 16 | 1270 | 30 |
| 1 camada × 6, população de 90 | 1 × 6 | 174 | 90 |

Todas usam mutação 10% com força 0,5. Os valores são pontos de partida para testar, não resultados medidos. Para
comparar, aplique uma, treine por um número fixo de gerações e olhe o gráfico **Evolução da nota**; depois repita com
as outras.

| Controle | Variável | Faixa | Efeito |
|---|---|---|---|
| Nova rede aleatória | `network` | — | sorteia um cérebro novo (não mexe no treino) |
| Camadas escondidas | `HIDDEN_LAYERS` | 1 – 8 | número de camadas escondidas; vale ao soltar o slider e converte todas as redes do treino ([04](04-rede-neural.md#número-de-camadas-escondidas-configurável)) |
| Neurônios por camada escondida | `HIDDEN_COUNT` | 2 – 32 | tamanho de cada uma das camadas escondidas; vale ao soltar o slider e converte todas as redes do treino ([04](04-rede-neural.md#número-de-neurônios-escondidos-configurável)) |
| Limite para apertar | `pressThreshold` | 0,1 – 0,9 | saída acima disso = tecla apertada |
| Peso de cada tecla | `actionWeights` | −10 – +10 | empurrão fixo em cada saída ([04](04-rede-neural.md#peso-de-cada-tecla-actionweights)) |
| Taxa de mutação | `mutationRate` | 1% – 50% | chance de cada peso mudar |
| Força da mutação | `mutationStrength` | 0,05 – 2 | tamanho da mudança |

Os pesos das teclas são salvos com o treino e, ao carregar, os sliders acompanham o valor salvo. Os outros
parâmetros valem só para a sessão.

## Telemetria

### Leitura, proporção e cards recolhíveis

Os gráficos e cards da telemetria seguem o mesmo estilo do painel (Inter, mesmas cores, bordas e títulos em caixa alta).

- **Texto legível com o zoom da página.** Em notebooks a página inteira fica com zoom de 0,7 a 0,82, e o texto de 12,5 px
  ficava com ~10 px reais. `updateTelemetryScale()` (`ai-telemetry.js`) lê o zoom do `body` e ajusta as variáveis
  `--tl-small` (legendas e notas, 12,5 a 14,5 px) e `--tl-num` (números de destaque, 17 a 20 px);
  `chartFontSize()` (13 a 15 px, Inter 500) é o texto desenhado nos canvases. Os gráficos são redesenhados quando
  mudam. A 1600×900 o menor texto tem ~11,4 px reais (antes ~10,2); em 1366×768 fica em ~10, o limite desse zoom.
- **Proporção na coluna dos gráficos:** rede neural e evolução da nota dividem a altura na razão **3 : 2** (antes 5 : 3),
  com `min-height` de 110 px nos canvases e 360 px na rede. A evolução da nota ganhou altura em todas as janelas; o
  gráfico das fases ficou ~10% mais baixo em 1366 e 1600 (o card de geração cresceu com a letra maior) e cresceu em
  1920 e 2560.
- **Cards recolhíveis**, como as seções do painel: clicar no título (ou Enter e Espaço) esconde o gráfico, com seta ▾/▸
  e `aria-expanded`. O estado fica em `localStorage["ai-telemetry-folded"]`. Um card recolhido não cresce
  (`.tl-card.folded`, `flex: none`) e os outros ocupam o espaço dele: recolhendo a rede, a evolução da nota passa de
  800×268 para 800×713 a 1600×900. O desenho se refaz sozinho ao recolher ou expandir.
- **Desenho:** margens e eixos medidos com `measureText`, grade tracejada discreta, série principal (melhor nota, loss
  de treino) mais grossa e com preenchimento em degradê, valor final escrito ao lado do último ponto, barras das fases
  limitadas a 56 px. Na rede neural as colunas partem do maior rótulo (21 entradas, 6 saídas), a letra segue a altura de
  cada linha e, abaixo de 10 px, só um rótulo sim e outro não é escrito.
- **Rótulos curtos** no card de geração (ger., nave, nota, fps, tempo, falta) e no do DQN (epis., decis., ε, memória,
  loss, recomp., vitórias), com o nome completo no `title` (aparece ao passar o mouse).
- **Modo DQN:** "Recompensa por episódio" (`tl-dqn-returns-card`) subiu para a coluna do jogo, abaixo de "DQN · Treino",
  e o valor Q das 18 ações ocupa a coluna dos gráficos inteira.

### Treino · geração em andamento (embaixo do jogo)

| Número | Significado |
|---|---|
| geração | geração que está jogando |
| nave | qual das 30 está jogando |
| fase | qual das 8 fases essa nave está jogando |
| nota atual | prévia da nota da nave (recordes atuais) |
| frames/s | frames do jogo simulados por segundo real |
| tempo | quanto a geração já levou (tempo real; pausas não contam) |
| falta | previsão: `tempo ÷ naves concluídas × naves restantes` (conta frações de nave pelas fases já jogadas) |

Abaixo:

- **30 casinhas**, uma por nave: verde = já jogou, amarela = jogando agora.
- **Pontos da nave atual por fase**: 8 cartões, cada um com os pontos e o **progresso contra o chefe** (`chefe 0%`,
  `chefe 84%`, `chefe ✓` se ele morreu); a cor da **borda de baixo** diz como a fase terminou (mesmas cores
  do gráfico "o que matou"); a fase em andamento fica amarela com a pontuação parcial. Passe o mouse para ver o
  motivo por escrito.
- **Teclas apertadas nesta geração**: % dos frames em que cada tecla esteve apertada, somando todas as naves
  da geração até agora.

### Rede neural ao vivo

O diagrama da rede **atual** (a nave jogando, a melhor sendo assistida, ou a rede aleatória):

- à esquerda, as **21 entradas** com o valor atual de cada uma;
- no meio, as **camadas escondidas** (uma coluna por camada);
- à direita, as **6 saídas** com o valor (já com o peso da tecla);
- cada **linha** é um peso: verde = positivo, vermelho = negativo; grossura e opacidade = tamanho do peso;
- cada **bolinha** acende conforme o valor do neurônio (0 = escura, 1 = clara); saída **amarela** = tecla apertada.

O diagrama tem 440 px de altura para os 19 rótulos caberem sem se sobrepor.

Funciona até no modo `Você`: dá para jogar e ver o que a rede faria.

### Evolução da nota (0 a 8)

Cada fase vale até 1: metade `pontos ÷ recorde`, metade o progresso contra o chefe. Linha **verde** = melhor nota de cada geração; linha **cinza** = média. A escala vai de 0 até a maior nota do
histórico. Olhe a tendência da **média** — a melhor oscila com o ruído da partida
(ver [05](05-neuroevolucao.md#ruído-na-nota)). A nota pode cair quando um recorde sobe.

### Melhor pontuação por fase (mapa de calor)

- uma **linha por fase** (F1–F8), uma **coluna por geração** (as últimas 60);
- quanto mais **claro**, mais pontos a melhor nave da geração fez naquela fase;
- a cor usa a **raiz quadrada** da pontuação: sem isso, uma fase de 1.900 pontos deixaria todas as de 100 pretas;
- à direita: `melhor da última geração / recorde da fase` — o recorde é a régua da nota.

Uma linha escura constante = fase em que a evolução não está avançando (foi assim que as fases 5 e 6 foram
diagnosticadas).

### Como as fases terminaram (o que matou)

Para a **última geração completa**: uma barra por fase com as 30 naves divididas pelo motivo do fim — venceu o
chefe, tempo esgotado, terreno, inimigo, chefe, tiro. Diz **o que** treinar: muita morte por terreno = falta
informação ou controle sobre o terreno; muita morte por tiro = falta desviar/derrubar tiros.

### Notas da última geração

As 30 notas da última geração, da maior para a menor. As 2 primeiras (verde claro) são a **elite**, que passa intacta.
Uma "escada" suave = população diversa; um bloco todo igual = população convergiu (todas parecidas).

### Erro por epoch (loss) — só no modo TensorFlow

Fica no painel, dentro da seção de treino por imitação (`ai-telemetry.js`). Mostra `epoch`, `loss` e `val_loss` e, abaixo, as
duas curvas por epoch (verde = treino, vermelho = validação), com o eixo x indo até o total de epochs. Recomeça a cada
clique em **Treinar**. O significado de cada curva está em [13](13-imitacao-tensorflow.md#treinar).

## Layout

A página é montada em três faixas: barra do topo, conteúdo (`#app-body`) e rodapé.

```
<nav>                 barra do topo (logo)
<div id="app-body">
  <main id="ai-layout">
    <div id="ai-game-column">   jogo + "Treino · geração em andamento"
    <div id="ai-side-column">   rede neural ao vivo + 4 gráficos
  </main>
  <aside id="ai-panel">        Painel da IA (inserido pelo ai-panel.js)
</div>
<footer id="game-footer">     controles · objetivo · botões na tela
```

| Largura da janela | Comportamento |
|---|---|
| ≥ 1500 px (painel aberto) ou ≥ 1200 px (painel recolhido) | duas colunas de conteúdo: jogo com **560 px** e gráficos com o resto; os gráficos **esticam** para preencher a altura |
| ≥ 1200 px | a página tem a altura exata da janela; o painel tem **340 px**, em uma coluna (abaixo); o conteúdo e o painel rolam por dentro se precisarem |
| < 1200 px | uma coluna (jogo com até 840 px, gráficos embaixo); o painel volta a **flutuar** à direita e pode ser recolhido |
| < 760 px | os gráficos ficam um embaixo do outro, e os números do progresso passam de 7 para 4 colunas |

### O painel numa coluna

O painel tem **uma coluna só**, de **340 px** em telas largas (eram 300 px; a fonte nova pede um pouco mais de espaço) e
280 px quando flutua em telas estreitas. Uma versão em duas colunas de 400 px foi testada e abandonada: cabia sem
rolagem, mas tirava largura dos gráficos e o texto ficava apertado.

- Os `div.ai-col` do `ai-panel.js` não criam caixa (`display: contents`): só agrupam as seções no código. A ordem
  vem de `order` nas classes `ai-section-modes`, `ai-s-train`, `ai-s-game`, `ai-s-ship` e `ai-section-network`:
  Quem controla, Treino, Jogo, Nave da IA, Rede e parâmetros.
- Os botões de treino ficam empilhados, um por linha, e os títulos de seção cabem em uma linha (`white-space: nowrap`:
  "TREINO · EVOLUÇÃO", "TREINO · IMITAÇÃO", "TREINO · DQN", "GRAVAÇÃO · VOCÊ"). Rótulos longos foram encurtados
  ("Neurônios por camada", "Intervalo de tiro", "Nova rede (N pesos)", "TensorFlow (imitação)").
- O `#ai-preset` tem regra própria (`width: 100%`, `min-width: 0`) e os nomes das configurações prontas são curtos
  ("1 × 6 (original)", "2 × 6", "4 × 6", "4 × 16", "1 × 6 · pop. 90"); a descrição completa aparece na nota abaixo.
  Os textos usam singular e plural corretos (`plural()` em `training.js`).
- **Rolagem:** sem as seções recolhidas, o modo **Rede** passava da altura do painel (1253 contra 996 px de layout a
  1600×900). Por isso as seções são recolhíveis (abaixo); com o estado inicial, nenhum dos 5 modos rola.
- `FIT_DESIGN_HEIGHT` (em `fit-screen.js`) é **1100** (era 1130), o que sobe um pouco o zoom da página.

### Seções recolhíveis

Clicar no título de uma seção (ou focar e apertar Enter ou Espaço) esconde o resto dela; a seta ▾/▸ ao lado do título
mostra o estado. O título é um botão (`role="button"`, `aria-expanded`). Só **Quem controla** fica sempre aberta.

- A escolha fica salva no navegador (`localStorage`, chave `ai-panel-folded`, lista dos títulos recolhidos) e vale
  nas próximas visitas.
- Estado inicial: recolhidas **Nave da IA**, **Rede · Teclas** e **Evolução · Mutação** (ajustes finos que quase
  ninguém mexe); o resto aberto. Com isso o modo Rede cabe sem rolagem em 1600×900.
- Os controles recolhidos continuam existindo (só ficam com `display: none`), então os valores seguem sendo salvos e
  atualizados; o treino e os sliders não dependem de a seção estar aberta.
- A antiga seção **Rede e parâmetros** foi dividida em três para recolher só o que não se usa:
  **Rede · Tamanho** (configuração pronta, nova rede, neurônios por camada, camadas escondidas),
  **Rede · Teclas** (limite para apertar e peso de cada tecla) e **Evolução · Mutação** (taxa e força).
  Os controles descritos na tabela abaixo estão nessas três seções.

Com o painel mais estreito que a versão de duas colunas, os gráficos ficam maiores: a 1600×900 a rede neural mede
800×444 (com o painel recolhido, chega a ~915 px de largura).

### Fonte

O painel, a telemetria (inclusive o texto desenhado nos canvases) e o rodapé usam **Inter** (400, 500 e 600, do Google
Fonts, com `system-ui` e `Segoe UI` de reserva), na variável `--ui-font`. As fontes pixeladas anteriores (VT323 e
Silkscreen) ficavam difíceis de ler em corpo pequeno e continuam só no jogo.

| Elemento | Tamanho |
|---|---|
| Corpo do painel e dos cards | 14,5 px |
| Botões | 14 px |
| Notas | 13 px |
| Rótulos pequenos | 12 px |
| Números de destaque | 19 px (níveis 18 px) |
| Títulos de seção | 11,5 px, peso 600, caixa alta |
| Texto dos canvases (`ctx.font`) | 12,5 px |

O espaço vem da coluna dos gráficos, que tinha largura de sobra (os canvases são bem mais largos que altos).
`FIT_DESIGN_HEIGHT` (em `fit-screen.js`) passou de 1130 para **1100**, o que sobe um pouco o zoom da página.
Medido (largura × altura visual) em 4 janelas, com o critério de nenhum gráfico ficar abaixo de 85% da área anterior (a rede e a evolução ficaram em 87% a 94%):

| Janela | Rede neural ao vivo | Evolução da nota | Como as fases terminaram |
|---|---|---|---|
| 1366×768 | 728×381 → 641×378 | 728×217 → 641×215 | 365×177 → 375×173 |
| 1600×900 | 853×447 → 750×444 | 853×254 → 750×252 | 428×206 → 440×201 |
| 1920×1080 | 1023×536 → 901×533 | 1023×305 → 901×303 | 514×249 → 528×246 |
| 2560×1440 | 1620×752 → 1520×752 | 1620×434 → 1520×434 | 536×564 → 536×581 |

Com o painel recolhido, os gráficos recuperam a largura (a 1600×900, a rede vai de 750 para 915 px).

Detalhes:

- **O jogo diminui só na tela.** O canvas continua 840 × 480 por dentro; o CSS só o desenha menor. Nada muda no jogo
  nem nos sensores.
- O `style.css` do jogo centraliza **todo** `<canvas>` da página (`left: 50%; transform: translateX(-50%)`). Os
  gráficos da telemetria anulam isso (`.tl-canvas`), senão aparecem deslocados.
- Os gráficos são redesenhados quando há geração nova **ou** quando a janela muda de tamanho (a chave
  `staticChartsKey` inclui largura e altura). `prepareCanvas()` ajusta a resolução do canvas ao tamanho na tela e à
  densidade de pixels, para não ficar borrado.
- Os canvas que esticam usam `flex: 1 1 0` com `min-height` fixo — sem isso, o tamanho do desenho viraria o tamanho
  do elemento e os gráficos cresceriam a cada redesenho.

### Rodapé

Uma faixa com os controles do teclado (setas, espaço, X), o objetivo e o interruptor **Botões na tela** (para celular).
O interruptor tem `role="switch"`, `aria-checked` e liga com Enter quando focado. Com os botões na tela ligados, a
legenda do teclado some.
