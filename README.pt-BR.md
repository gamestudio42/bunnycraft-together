<p align="center">
  <img src="docs/readme/mark.svg" width="88" alt="BunnyCraft Together">
</p>

<h1 align="center">BunnyCraft Together</h1>

<p align="center"><strong>Pinte, construa e brinque com o coelhinho. Duas pessoas, um link.</strong></p>

<p align="center">
  Um jogo pacífico no navegador para o Marcel Savegnago construir com o filho.
  Tem 23 cores, coelhinho, gatinho e cachorrinho, e uma sala para exatamente duas pessoas.
  Sem monstros. As palavras da tela estão em português.
</p>

## Jogar

Abra **[gamestudio42.github.io/bunnycraft-together](https://gamestudio42.github.io/bunnycraft-together/)**.

1. Toque em **Jogar** para continuar o mundo salvo, ou começar um mundo novo.
2. **Construir.** O botão direito coloca. O esquerdo tira. No celular, a cenoura pega e o tijolo coloca.
3. **Pintar.** Toque em **Pintar**, escolha uma cor grande e pinte a parede. São 23 cores.
4. Dê cenoura ao coelhinho. Ele pula. O gatinho e o cachorrinho também podem vir.

### Jogar juntos

**Jogar juntos** abre uma sala para duas pessoas.

1. Uma pessoa toca em **Criar sala** e copia o link. Ele termina em `#join=<segredo>`.
2. A outra abre o link e entra no mesmo mundo.
3. Cada uma vê a outra: posição, para onde olha, e um boneco simples. O amigo usa camisa rosa e o nome **Amigo**.
4. Colocar, quebrar e pintar blocos vale para os dois. Quem criou a sala decide o mundo.
5. Uma terceira pessoa é recusada: **Essa sala já tem duas pessoas.**
6. Quem criou a sala guarda o mundo neste navegador, do mesmo jeito que uma partida sozinha, e pode continuar depois em **Jogar**.

Não há servidor do jogo. Dá para publicar em uma página estática ou no GitHub Pages. A internet pública (EMQX e HiveMQ) só carrega o aperto de mão, já fechado com o segredo do link. O mundo vai direto de um navegador ao outro.

**Não há relay TURN.** Se os dois estiverem atrás de um NAT simétrico ou de um CGNAT, a sala pode não abrir. O Wi-Fi de casa costuma funcionar. O jogo não usa um relay pago.

A base secreta, a vila e a cenoura dourada continuam no mundo, como no Coelhinho Craft Pintar.

## Créditos

BunnyCraft Together parte do [Coelhinho Craft Pintar](https://github.com/gamestudio42/coelhinho-craft-pintar), feito para o Antonio, licença MIT. Este repositório mantém essa licença.

A sala de duas pessoas segue o desenho do [Void Dominion](https://github.com/gamestudio42/void-dominion): o navegador anfitrião manda, o WebRTC leva o jogo, e os brokers MQTT públicos só fazem o cumprimento.

## Licença

MIT ([`LICENSE`](LICENSE)). Copyright (c) 2026 Game Studio 42.
