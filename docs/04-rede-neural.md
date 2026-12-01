# 04 — Rede neural

A rede neural é o cérebro da Fase 2. Ela recebe os 21 números do `getInputs()` e devolve 6 números, um para cada
tecla. Toda a rede é escrita à mão em `brain-nn.js`, sem bibliotecas, para dar para ver cada conta.

## Formato: 21 → 6 → 6 → 6 → 6 → 6

```mermaid
flowchart LR
    subgraph Entradas [21 entradas]
        i0[Altura nave] & i1[Horizontal nave] & i2[Existe tiro?] & i3[Dist. tiro] & i4[Altura tiro]
        i5[Existe inimigo?] & i6[Dist. inimigo] & i7[Altura inimigo] & i8[Tem especial?]
        i9[Espaço acima] & i10[Espaço abaixo]
        i11[Existe item?] & i12[Dist. item] & i13[Altura item] & i14[Item é vida?]
        i15[Perigo tiro] & i16[Onde: tiro] & i17[Perigo inimigo] & i18[Onde: inimigo]
        i19[Teto à frente] & i20[Chão à frente]
    end
    subgraph Escondida1 [escondida 1: 6 neurônios]
        h0((h0)) & h1((h1)) & h2((h2)) & h3((h3)) & h4((h4)) & h5((h5))
    end
    subgraph Escondida2 [escondida 2: 6 neurônios]
        g0((g0)) & g1((g1)) & g2((g2)) & g3((g3)) & g4((g4)) & g5((g5))
    end
    subgraph Escondida3 [escondida 3: 6 neurônios]
        k0((k0)) & k1((k1)) & k2((k2)) & k3((k3)) & k4((k4)) & k5((k5))
    end
    subgraph Escondida4 [escondida 4: 6 neurônios]
        m0((m0)) & m1((m1)) & m2((m2)) & m3((m3)) & m4((m4)) & m5((m5))
    end
    subgraph Saídas [6 saídas]
        o0[up] & o1[down] & o2[left] & o3[right] & o4[fire] & o5[special]
    end
    Entradas --> Escondida1 --> Escondida2 --> Escondida3 --> Escondida4 --> Saídas
```

- **Escondida 1 (`network.hidden[0]`):** 6 neurônios (o padrão; ver [abaixo](#número-de-neurônios-escondidos-configurável)) × (21 pesos + 1 bias) = **132 números**.
- **Escondidas 2, 3 e 4 (`network.hidden[1..3]`):** 6 neurônios × (6 pesos + 1 bias) = **42 números** cada, **126** no total. Todas têm o mesmo tamanho da primeira. O número de camadas é `HIDDEN_LAYERS` (padrão 4, de 1 a 8), em `brain-nn.js`, e se muda no painel ([abaixo](#número-de-camadas-escondidas-configurável)).
- **Camada de saída:** 6 neurônios × (6 pesos + 1 bias) = **42 números**.
- **Total: 300 números.** Esses 300 números *são* o cérebro: duas redes com os mesmos 300 números jogam igual.

"Totalmente conectada": cada neurônio de uma camada recebe **todas** as saídas da camada anterior.

## Um neurônio

```js
function neuron(inputs, weights, bias) {
    let sum = bias;
    for (let i = 0; i < inputs.length; i++) sum += inputs[i] * weights[i];
    return sum;
}
function sigmoid(x) { return 1 / (1 + Math.exp(-x)); }
```

1. multiplica cada entrada pelo seu **peso** e soma tudo, mais o **bias**;
2. passa a soma pela **sigmoide**, que "achata" qualquer número para ficar entre 0 e 1:

| soma | sigmoide |
|---|---|
| −6 | 0,002 |
| −2 | 0,12 |
| 0 | 0,5 |
| +2 | 0,88 |
| +6 | 0,998 |

- **Peso positivo:** quanto maior a entrada, mais o neurônio liga.
- **Peso negativo:** quanto maior a entrada, mais o neurônio desliga.
- **Bias:** a "vontade" do neurônio quando todas as entradas são 0.

### Exemplo de conta

Um neurônio de saída `fire` com pesos `[2, 0, −1, 0, 0, 0]` e bias `−0,5`, recebendo da camada escondida
`[0,9, 0,3, 0,8, 0,1, 0,5, 0,2]`:

```
soma = −0,5 + 0,9×2 + 0,3×0 + 0,8×(−1) + 0 + 0 + 0 = 0,5
sigmoide(0,5) = 0,62   →   0,62 > 0,5 (limite)  →  atira
```

## Do número à tecla

```js
function predict(network, inputs) {
    const last = network.hidden.reduce((values, layer) => runLayer(values, layer), inputs);
    return network.output.map((n, i) =>
        sigmoid(neuron(last, n.weights, n.bias) + actionWeights[ACTION_KEYS[i]]));
}
function nnDecide(state, network) {
    const outputs = predict(network, getInputs(state));
    // cada saída acima do limite = tecla apertada
}
```

### Limite para apertar (`pressThreshold`, padrão 0,5)

Saída acima do limite = tecla apertada naquele frame. Ajustável no painel. Como a sigmoide vale 0,5 quando a soma é 0,
com limite 0,5 a regra equivale a "aperta se a soma for positiva".

### Peso de cada tecla (`actionWeights`)

Um número fixo **somado à saída antes da sigmoide**, igual para todas as redes, ajustável no painel (−10 a +10) e
salvo junto com o treino:

| Tecla | Padrão | Efeito |
|---|---|---|
| up / down | 0 | neutros — mesmo peso para os dois |
| left / right | −3 | precisam de mais "vontade" para apertar |
| fire | +2 | aperta com facilidade |
| special | −8 | só aperta quando a rede "quer muito" — guarda a munição |

A evolução continua decidindo **quando** apertar; o peso só muda **o quanto custa** apertar. Os valores são grandes
porque as redes treinadas somam valores grandes nas saídas (medido: mediana +9 no especial, +7 no tiro). Com ±1 quase
nada mudava; com −8 no especial ele caiu de 100% para ~27% dos frames.

O peso **não apaga um hábito aprendido**: com up e down em 0, as redes medidas ainda usavam ↑ 60% e ↓ 18% dos frames,
porque os pesos *dentro* da rede é que preferem subir.

## Como a rede nasce

```js
function randomWeight() { return Math.random() * 2 - 1; }   // entre −1 e 1
function createNetwork() {
    return {
        hidden: [createLayer(21, 6), createLayer(6, 6), createLayer(6, 6), createLayer(6, 6)],   // HIDDEN_LAYERS = 4
        output: createLayer(6, 6),
    };
}
```

Uma rede recém-criada não sabe nada: aperta teclas mais ou menos ao acaso conforme a situação. O botão
**"Nova rede aleatória"** do painel sorteia uma.

## Limite dos pesos: ±4 (`WEIGHT_LIMIT`)

Nenhum peso passa de −4 a +4 (o limite é aplicado na mutação — ver [05](05-neuroevolucao.md#mutação)).

Por quê: sem limite, as mutações se acumulam e os pesos crescem sem parar — chegaram a **31** depois de 125 gerações
(mediana 6,3). Com pesos enormes:

- a soma de todo neurônio fica sempre muito positiva ou muito negativa;
- a sigmoide vira um interruptor: sempre 0 ou sempre 1;
- uma mutação de ±0,5 não muda nada — a evolução **trava**.

Foi assim que a saída `down` morreu: bias −27, e nenhuma combinação de entradas fazia a nave descer. Ver o caso
completo em [09 — Diário de decisões](09-diario-de-decisoes.md#a-nave-não-descia-saturação-dos-pesos).

## A rede como lista: o genoma

Para a evolução, a rede é "achatada" numa lista de 300 números (`networkToGenome`), nesta ordem:

```
[ h0: w0..w20, bias ] [ h1: … ] … [ h5: … ]      ← 6 × 22 = 132 (escondida 1)
[ g0: w0..w5, bias ] [ g1: … ] … [ g5: … ]       ← 6 × 7  = 42  (escondida 2; iguais: escondidas 3 e 4)
[ up: w0..w5, bias ] [ down: … ] … [ special: … ] ← 6 × 7  = 42 (camada de saída)
```

`genomeToNetwork` faz o caminho de volta. Ver [05 — Neuroevolução](05-neuroevolucao.md).

## Número de neurônios escondidos (configurável)

O padrão é 6 (`DEFAULT_HIDDEN_COUNT`), mas o painel tem um slider **Neurônios por camada escondida** (2 a 32), que vale para todas as camadas. O tamanho do genoma
é `N × 22 + 3 × N × (N + 1) + 6 × (N + 1)`: 300 com 6, 446 com 8, 810 com 12.

| Neurônios | Genoma |
|---|---|
| 6 | 300 |
| 8 | 446 |
| 12 | 810 |

`setHiddenCount()` (`training.js`) converte **todas** as redes do treino de uma vez, com `resizeGenome()`:

- **Aumentar:** os neurônios novos nascem aleatórios, mas com **peso 0 na camada seguinte** (os de cada camada escondida
  não alimentam a próxima; os da última não alimentam a saída). A rede continua dando
  exatamente as mesmas saídas (conferido no navegador: 6 → 12 sem diferença), e a evolução ajusta os novos.
- **Diminuir:** os últimos neurônios são cortados. A rede pode jogar diferente, então o painel pede confirmação, a
  geração recomeça e a melhor nave perde a nota (não é mais a rede que foi avaliada).

Mais neurônios dão mais capacidade, mas aumentam o espaço de busca: com 30 naves por geração a evolução pode andar
mais devagar. O número vale ao soltar o slider e é salvo no treino (`hiddenCount`); treinos antigos, sem o campo,
carregam como 6.

## Número de camadas escondidas (configurável)

O painel tem também o slider **Camadas escondidas** (1 a 8; padrão `DEFAULT_HIDDEN_LAYERS` = 4). Ele vale ao soltar e
é salvo no treino (`hiddenLayers`). `setHiddenLayers()` (`training.js`) converte **todas** as redes do treino com
`resizeLayers()`:

- **Aumentar:** as camadas novas entram entre a última escondida e a saída como camadas **repassadoras**: cada
  neurônio só repassa o de mesmo número da camada anterior (peso `WEIGHT_LIMIT` nele, 0 nos outros, bias
  −`WEIGHT_LIMIT`/2). A rede joga **quase igual** (a sigmoide é aplicada de novo e o sinal fica um pouco mais
  achatado; medido de 2 para 5 camadas: saídas com diferença de ~0,02) e a evolução ajusta o resto.
- **Diminuir:** as últimas camadas são cortadas. A rede pode jogar diferente, então o painel pede confirmação, a
  geração recomeça e a melhor nave perde a nota.

O tamanho do genoma é `N × 22 + (C − 1) × N × (N + 1) + 6 × (N + 1)`, com `N` neurônios e `C` camadas: com 6
neurônios, 174 com 1 camada, 216 com 2, 300 com 4 e 384 com 6. Mais camadas aumentam o espaço de busca, e com 30
naves por geração a evolução pode ficar mais lenta.

Ao carregar um treino salvo, o número de camadas **dele** vale (o slider acompanha); treinos sem o campo
`hiddenLayers` têm 1 camada.

## Como a rede cresceu (e como treinos antigos são aproveitados)

| Versão | Entradas | Saídas | Tamanho do genoma | O que entrou |
|---|---|---|---|---|
| 1 | 8 | 5 | 89 | posição da nave, tiro e inimigo mais próximos |
| 2 | 9 | 6 | 102 | + "tem especial?" e a saída `special` |
| 3 | 11 | 6 | 114 | + espaço acima e abaixo (terreno) |
| 4 | 19 | 6 | 162 | + item coletável (4 entradas) e perigo iminente de tiros e inimigos (4 entradas) |
| 5 | 21 | 6 | 174 (com 6 escondidos; 286 com 10) | + teto e chão à frente, com sinal (2 entradas) |
| 6 | 21 | 6 | 216 (com 6 escondidos) | + segunda camada escondida |
| 7 (atual) | 21 | 6 | 300 (com 6 escondidos) | + terceira e quarta camadas escondidas (`HIDDEN_LAYERS = 4`) |

Entradas e saídas novas sempre entram **no fim** da lista. Assim, `upgradeGenome()` converte um genoma antigo sem
perder o aprendizado:

- cada neurônio escondido ganha **peso 0** para cada entrada nova → ele continua calculando exatamente o mesmo;
- a camada de saída ganha neurônios novos **aleatórios**, que a evolução vai ajustar.

Foi conferido no navegador: a rede convertida dá saídas idênticas à original (diferença 0) nas saídas que já existiam.
O formato antigo é reconhecido pelo tamanho do genoma (`LEGACY_SHAPES`).

### Treinos sem `hiddenLayers`

Sem o campo, o genoma é de uma camada só e `upgradeGenome(genome)` só o converte para as entradas e saídas atuais.
Para ter mais camadas, use o slider: as camadas novas são repassadoras (ver acima). Cada neurônio novo só **repassa** o
neurônio de mesmo número da camada anterior (peso `WEIGHT_LIMIT` nele, 0 nos outros, bias
−`WEIGHT_LIMIT`/2). A rede joga **parecido, mas não idêntico**: a sigmoide é aplicada de novo em cada camada nova (medido
num genoma de 2 camadas convertido para 4: saídas com diferença de ~0,01), e a evolução ajusta o resto.

## Onde ver a rede funcionando

O card **"Rede neural ao vivo"** da telemetria desenha a rede atual a cada 100 ms: cada linha é um peso (verde =
positivo, vermelho = negativo, grossura = força), cada bolinha acende conforme o valor do neurônio, e a saída fica
amarela quando a tecla está apertada. Ver [08](08-painel-e-telemetria.md#rede-neural-ao-vivo).
