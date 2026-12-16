/*
 * Studio opening and ending, with no dependencies: one classic script, no build.
 *
 *   GS42.abertura({ aoTerminar })     studio video before the game
 *   GS42.encerramento({ aoFechar })   logo, thanks, and links at the end
 *
 * Addresses, links, files, and copy live in ESTUDIO below.
 */
(function () {
  'use strict';

  // ======================= EDIT HERE =======================
  var ESTUDIO = {
    // Paths relative to the game page.
    video: 'midia/gamestudio42.mp4',
    logo: 'midia/gamestudio42-logo.svg',
    nome: 'Game Studio 42',
    // Shown under the opening (text) and the ending (as links).
    links: [
      { texto: 'gamestudio42.com.br', url: 'https://gamestudio42.com.br' },
      { texto: 'github.com/gamestudio42', url: 'https://github.com/gamestudio42' },
    ],
    // BunnyCraft Together saves { volume, muted } here. {"master":0} still counts as mute.
    chaveVolume: 'bunnycraft-together.settings',
    // Query flag that skips the opening (?abertura=0), useful in tests.
    parametroPular: 'abertura',
    // How long to wait for the video before continuing, in ms.
    esperaMaxima: 4000,
  };
  // ===========================================================

  var params = new URLSearchParams(location.search);

  /** Silent for ?som=0, {"master":0}, or this game's saved mute / zero volume. */
  function mudo() {
    if (params.get('som') === '0') return true;
    try {
      var volume = JSON.parse(localStorage.getItem(ESTUDIO.chaveVolume) || 'null');
      if (!volume || typeof volume !== 'object') return false;
      return volume.master === 0 || volume.muted === true || volume.volume === 0;
    } catch (erro) {
      return false;
    }
  }

  function movimentoReduzido() {
    try {
      return window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    } catch (erro) {
      return false;
    }
  }

  function linhaDeLinks(comoLink) {
    var p = document.createElement('p');
    p.className = 'gs42-links';
    ESTUDIO.links.forEach(function (item) {
      var el = document.createElement(comoLink ? 'a' : 'span');
      el.textContent = item.texto;
      if (comoLink) {
        el.href = item.url;
        el.target = '_blank';
        el.rel = 'noopener';
        // A click on a link follows the link and does not close the screen.
        el.addEventListener('pointerdown', function (e) { e.stopPropagation(); });
      }
      p.appendChild(el);
    });
    return p;
  }

  /**
   * Opening: about 4s of video over the load, every time the game starts.
   * A click or a key skips it. Sound plays unless the game is muted or the
   * browser blocks audio before a gesture (then it plays muted). Automated
   * browsers, reduced motion, and ?abertura=0 skip straight through.
   */
  function abertura(opcoes) {
    opcoes = opcoes || {};
    var aoTerminar = opcoes.aoTerminar || function () {};

    if (navigator.webdriver || movimentoReduzido() || params.get(ESTUDIO.parametroPular) === '0') {
      aoTerminar();
      return;
    }

    var tela = document.createElement('div');
    tela.className = 'gs42-abertura';
    tela.setAttribute('aria-hidden', 'true');
    var video = document.createElement('video');
    video.src = ESTUDIO.video;
    video.playsInline = true;
    video.preload = 'auto';
    video.muted = true;
    tela.appendChild(video);
    tela.appendChild(linhaDeLinks(false));
    document.body.appendChild(tela);

    var acabou = false;
    function fim() {
      if (acabou) return;
      acabou = true;
      window.removeEventListener('keydown', pular, true);
      tela.classList.add('gs42-saindo');
      try { video.pause(); } catch (erro) { /* nothing was playing */ }
      window.setTimeout(function () { tela.remove(); }, 470);
      aoTerminar();
    }
    function pular(evento) {
      if (evento) { evento.preventDefault(); evento.stopPropagation(); }
      fim();
    }

    tela.addEventListener('pointerdown', pular);
    window.addEventListener('keydown', pular, true);
    video.addEventListener('ended', fim);
    video.addEventListener('error', fim);
    // A video that never starts must not hold the game.
    window.setTimeout(function () { if (video.paused) fim(); }, ESTUDIO.esperaMaxima);

    function tocarSemSom() {
      video.muted = true;
      var p = video.play();
      if (p && p.catch) p.catch(fim);
    }
    if (mudo()) tocarSemSom();
    else {
      video.muted = false;
      var comSom = video.play();
      if (comSom && comSom.catch) comSom.catch(tocarSemSom);
    }
  }

  /**
   * Ending: the logo fades in, a thank-you line, optional credits, and links.
   * A click outside the links, or any key, closes it after `travaMs`.
   *
   *   GS42.encerramento({
   *     titulo: 'Obrigado por jogar',
   *     creditos: ['A game by someone', 'Music: ...'],
   *     comSom: true,          // also play the opening video's audio
   *     aoFechar: function () { ... back to the title ... },
   *   });
   */
  function encerramento(opcoes) {
    opcoes = opcoes || {};
    var aoFechar = opcoes.aoFechar || function () {};
    var travaMs = opcoes.travaMs == null ? 1500 : opcoes.travaMs;

    var tela = document.createElement('div');
    tela.className = 'gs42-encerramento';
    tela.setAttribute('role', 'dialog');
    tela.setAttribute('aria-label', ESTUDIO.nome);

    var logo = document.createElement('img');
    logo.src = ESTUDIO.logo;
    logo.alt = ESTUDIO.nome;
    tela.appendChild(logo);

    var h1 = document.createElement('h1');
    h1.textContent = opcoes.titulo || 'Obrigado por jogar';
    tela.appendChild(h1);

    if (opcoes.creditos && opcoes.creditos.length) {
      var ul = document.createElement('ul');
      ul.className = 'gs42-creditos';
      opcoes.creditos.forEach(function (linha) {
        var li = document.createElement('li');
        li.textContent = linha;
        ul.appendChild(li);
      });
      tela.appendChild(ul);
    }

    tela.appendChild(linhaDeLinks(true));

    var dica = document.createElement('p');
    dica.className = 'gs42-dica';
    dica.textContent = opcoes.dica || 'clique ou aperte uma tecla para continuar';
    tela.appendChild(dica);

    document.body.appendChild(tela);
    requestAnimationFrame(function () { tela.classList.add('gs42-visivel'); });

    // Studio sound: the opening video's audio, without showing the video.
    var som = null;
    if (opcoes.comSom && !mudo()) {
      som = document.createElement('video');
      som.src = ESTUDIO.video;
      som.style.display = 'none';
      var p = som.play();
      if (p && p.catch) p.catch(function () { /* the browser blocked sound: stay quiet */ });
    }

    var abertoEm = performance.now();
    var fechou = false;
    function fechar(evento) {
      if (fechou || performance.now() - abertoEm < travaMs) return;
      if (evento) { evento.preventDefault(); evento.stopPropagation(); }
      fechou = true;
      window.removeEventListener('keydown', fechar, true);
      if (som) try { som.pause(); } catch (erro) { /* nothing was playing */ }
      tela.classList.remove('gs42-visivel');
      window.setTimeout(function () { tela.remove(); }, 620);
      aoFechar();
    }
    tela.addEventListener('pointerdown', fechar);
    window.addEventListener('keydown', fechar, true);
  }

  window.GS42 = { ESTUDIO: ESTUDIO, abertura: abertura, encerramento: encerramento };
})();
