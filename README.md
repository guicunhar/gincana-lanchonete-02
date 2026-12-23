# 🍔 Gincana Lanchonete 2: Jogo da Pergunta

Descubra a resposta de uma pergunta escondida, com as palavras abrindo uma a uma. Uma tela na TV, uma no celular de cada jogador e uma para o apresentador.

A primeira gincana está em [gincana-lanchonete-01](https://github.com/guicunhar/gincana-lanchonete-01).

## Como rodar no Wi-Fi

Precisa do [Node.js](https://nodejs.org) (versão LTS) no notebook.

```bash
git clone https://github.com/guicunhar/gincana-lanchonete-02.git
cd gincana-lanchonete-02
npm install
npm start
```

Da próxima vez, só `npm start` dentro da pasta. A instalação precisa de internet. O jogo em si roda sem internet, só com o Wi-Fi.

A janela mostra três endereços:

| Tela | Onde abrir |
|---|---|
| **TV** | `http://localhost:3000/tv` no notebook ligado na TV (F11 = tela cheia) |
| **Jogadores** | apontam a câmera para o QR code da TV |
| **Apresentador** | aponte seu celular para o QR code da janela do servidor, ou abra `/adm` e digite o PIN |

Mostre na TV só o navegador: a janela do servidor tem o PIN.

### Se o celular não abrir

1. Confira se ele está no **mesmo Wi-Fi** do notebook (dados móveis desligados ajudam).
2. No Windows, **permita o Node.js no firewall**, em redes privadas e públicas.
3. Wi-Fi de visitantes ou de lanchonete costuma **bloquear um aparelho de falar com outro**. Use outra rede ou o roteador de um celular.
4. Se a janela listar vários endereços, fixe o certo: `IP=192.168.0.10 npm start` (Mac/Linux) ou, no PowerShell, `$env:IP="192.168.0.10"; npm start`.
5. Não deixe o notebook dormir.

## Suas perguntas

Na primeira vez, o jogo cria o arquivo `perguntas.txt`. Uma pergunta por linha:

```
Qual é a cor do sol? | Amarelo ; Amarela
```

Depois do `|` vêm as respostas aceitas, separadas por `;`. Acentos, maiúsculas e pontuação não importam. O jogo usa todas as linhas, na ordem.
O arquivo não vai para o GitHub, porque este repositório é público. Guarde uma cópia.

## Regras

- Artigos, preposições e palavras como "qual" e "que" já começam abertos. As outras viram números.
- A cada rodada, um jogador (em rodízio) abre uma palavra e todos têm 30 segundos para um chute.
- O apresentador valida os chutes e revela. Se alguém acertou, a pergunta acaba.
- Pontos por ordem de envio: 10, 9, 8… A última pergunta vale o dobro.
- Antes das perguntas 1, 5 e 10, cada um escolhe um power up que ainda não escolheu.
- Só um power up por pergunta: Primeira letra, Acertei e acabou, Palavra extra, Roubar, Dobro ou nada.
- Caiu ou trocou de celular? Entre de novo com o mesmo nome.

O jogo é salvo em `data/`. Se o servidor fechar, `npm start` continua de onde parou. Para recomeçar, use **Zerar** na tela do apresentador.

## Código

- `src/pergunta/engine.js`: regras · `src/pergunta/index.js`: rede e telas · `public/pergunta/`: as três telas
- `npm test` roda os testes das regras
