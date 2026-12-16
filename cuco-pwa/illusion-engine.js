"use strict";

(() => {
  const rad = Math.PI / 180;
  const normalitza = angle => (angle % 360 + 360) % 360;
  const diferencia = (a, b) => normalitza(a - b + 180) - 180;
  const limita = (valor, min, max) => Math.min(max, Math.max(min, valor));
  const campVertical = 60;
  const ampladaRelativa = 0.64;
  const controls = Object.freeze({
    escala: Object.freeze({min: 10, max: 250, pas: 1, inicial: 100}),
    horitzontal: Object.freeze({min: -45, max: 45, pas: 0.1, inicial: 0}),
    vertical: Object.freeze({min: -45, max: 45, pas: 0.1, inicial: 0}),
    rotacio: Object.freeze({min: -180, max: 180, pas: 1, inicial: 0}),
    estabilitzacio: Object.freeze({min: 0, max: 100, pas: 1, inicial: 60})
  });

  function ajustosValids(ajustos) {
    return Object.fromEntries(Object.entries(controls).map(([clau, camp]) => {
      const valor = ajustos?.[clau];
      return [clau, Number.isFinite(valor) ? limita(valor, camp.min, camp.max) : camp.inicial];
    }));
  }

  const horitzontal = () => window.screen.orientation?.type?.startsWith("landscape") ||
    window.orientation === 90 || window.orientation === -90 || innerWidth > innerHeight;

  let permisOrientacio = false;
  async function demanaOrientacio() {
    const sensor = window.DeviceOrientationEvent;
    if (!sensor) return false;
    if (permisOrientacio || typeof sensor.requestPermission !== "function") return true;
    try {
      permisOrientacio = await sensor.requestPermission() === "granted";
      return permisOrientacio;
    } catch { return false; }
  }

  // La mateixa convenció que l'eina de captura: rumb de la càmera i gir lateral en graus.
  function creaOrientacio({actualitza, declinacio = 0, pes = () => 0.26, filtraGir = false}) {
    let anterior = null;
    let vectorX = 0, vectorY = 0;
    let actiu = false;

    function orientar(e) {
      const ios = Number.isFinite(e.webkitCompassHeading) && e.webkitCompassHeading >= 0;
      if (!ios && (!(e.absolute || e.type === "deviceorientationabsolute") || !Number.isFinite(e.alpha))) return;
      if (!Number.isFinite(e.beta) || !Number.isFinite(e.gamma)) return;
      const beta = e.beta * rad, gamma = e.gamma * rad, alfa = e.alpha * rad;
      const altura = Math.asin(limita(-Math.cos(beta) * Math.cos(gamma), -1, 1)) / rad;
      if (Math.abs(altura) > 80 || e.beta <= 0 || horitzontal()) {
        anterior = null;
        actualitza(null, "Posa el mòbil en vertical i acosta'l a l'horitzó.");
        return;
      }
      if (ios && e.webkitCompassAccuracy < 0) {
        anterior = null;
        actualitza(null, "Calibra la brúixola dibuixant un 8 amb el mòbil.");
        return;
      }
      const est = -Math.cos(alfa) * Math.sin(gamma) - Math.sin(alfa) * Math.sin(beta) * Math.cos(gamma);
      const nord = -Math.sin(alfa) * Math.sin(gamma) + Math.cos(alfa) * Math.sin(beta) * Math.cos(gamma);
      const angle = ios ? e.webkitCompassHeading : Math.atan2(est, nord) / rad;
      const gir = Math.atan2(-Math.cos(beta) * Math.sin(gamma), Math.sin(beta)) / rad;
      const factor = anterior ? pes() : 1;
      vectorX = (1 - factor) * vectorX + factor * Math.cos(angle * rad);
      vectorY = (1 - factor) * vectorY + factor * Math.sin(angle * rad);
      anterior = {
        hora:Date.now(), angle, altura,
        rumb:normalitza(Math.atan2(vectorY, vectorX) / rad + declinacio),
        inclinacio:anterior ? anterior.inclinacio + factor * (altura - anterior.inclinacio) : altura,
        gir:anterior && filtraGir ? anterior.gir + factor * diferencia(gir, anterior.gir) : gir,
        font:ios ? "webkitCompassHeading" : "Euler absolut",
        precisioRumb:ios && Number.isFinite(e.webkitCompassAccuracy) ? e.webkitCompassAccuracy : null
      };
      actualitza(anterior, "");
    }

    return {
      inicia() {
        if (actiu) return;
        actiu = true;
        window.addEventListener("deviceorientationabsolute", orientar);
        window.addEventListener("deviceorientation", orientar);
      },
      atura() {
        actiu = false;
        anterior = null;
        vectorX = vectorY = 0;
        window.removeEventListener("deviceorientationabsolute", orientar);
        window.removeEventListener("deviceorientation", orientar);
      }
    };
  }

  function creaCamera(video) {
    let sessio = 0;
    let flux = null;

    function atura() {
      sessio++;
      flux?.getTracks().forEach(pista => pista.stop());
      flux = null;
      video.srcObject = null;
    }

    return {
      atura,
      async inicia() {
        atura();
        const id = sessio;
        if (!navigator.mediaDevices?.getUserMedia) throw Error("Obre la pàgina per HTTPS per accedir a la càmera.");
        try {
          const corrent = await navigator.mediaDevices.getUserMedia({video:{facingMode:{exact:"environment"}},audio:false});
          if (id !== sessio) {
            corrent.getTracks().forEach(pista => pista.stop());
            return false;
          }
          flux = corrent;
          video.srcObject = flux;
          await video.play();
          return id === sessio;
        } catch (e) {
          if (id !== sessio) return false;
          atura();
          if (e.name === "NotAllowedError") throw Error("Cal donar permís a la càmera.");
          if (e.name === "OverconstrainedError" || e.name === "NotFoundError") throw Error("No s'ha trobat la càmera posterior.");
          throw e;
        }
      }
    };
  }

  // Projecció de Rex: amplada relativa al visor i camp vertical independent de l'escala.
  function projecta(amplada, alcada, ancoratge, orientacio, ajustos, proporcio) {
    const azimut = diferencia(ancoratge.azimut + ajustos.horitzontal, orientacio.rumb);
    const elevacio = ancoratge.elevacio + ajustos.vertical - orientacio.inclinacio;
    if (Math.abs(azimut) >= 80 || Math.abs(elevacio) >= 80) return null;
    const focal = alcada / (2 * Math.tan(campVertical * rad / 2));
    const girCamera = ((ancoratge.girLateral ?? 0) - orientacio.gir) * rad;
    const ampleImatge = alcada * ampladaRelativa * ajustos.escala / 100;
    return {
      x:amplada / 2, y:alcada / 2,
      dx:focal * Math.tan(azimut * rad), dy:-focal * Math.tan(elevacio * rad),
      girCamera, girImatge:ajustos.rotacio * rad,
      amplada:ampleImatge, alcada:ampleImatge * proporcio
    };
  }

  // Els jocs i l'eina poden obrir el mateix visor a partir de la mateixa fitxa exportada.
  function creaVisor({video, canvas, ancoratge, ajustos, imatge, informa = () => {}}) {
    const ctx = canvas.getContext("2d");
    const camera = creaCamera(video);
    let parametres = ajustosValids(ajustos);
    let orientacio = null, missatgeSensor = "", marc = 0, sessio = 0, iniciat = false;
    const sensor = creaOrientacio({
      actualitza(lectura, missatge) { orientacio = lectura; missatgeSensor = missatge; },
      declinacio:ancoratge.declinacioAplicada ?? 0,
      pes:() => Math.pow(0.26, parametres.estabilitzacio / 60),
      filtraGir:true
    });

    function dibuixa() {
      const amplada = canvas.clientWidth, alcada = canvas.clientHeight;
      const densitat = Math.min(window.devicePixelRatio || 1, 2);
      const pixelsX = Math.round(amplada * densitat), pixelsY = Math.round(alcada * densitat);
      if (canvas.width !== pixelsX || canvas.height !== pixelsY) {
        canvas.width = pixelsX;
        canvas.height = pixelsY;
      }
      ctx.setTransform(densitat, 0, 0, densitat, 0, 0);
      ctx.clearRect(0, 0, amplada, alcada);
      if (orientacio && Date.now() - orientacio.hora < 1200 && video.readyState >= 2 && !video.paused) {
        let visible = false;
        const posicio = projecta(amplada, alcada, ancoratge, orientacio, parametres, imatge.naturalHeight / imatge.naturalWidth);
        if (posicio && amplada && alcada) {
          const cos = Math.cos(posicio.girCamera), sin = Math.sin(posicio.girCamera);
          const centreX = posicio.x + cos * posicio.dx - sin * posicio.dy;
          const centreY = posicio.y + sin * posicio.dx + cos * posicio.dy;
          const rotacio = posicio.girCamera + posicio.girImatge;
          const radiX = (Math.abs(Math.cos(rotacio)) * posicio.amplada + Math.abs(Math.sin(rotacio)) * posicio.alcada) / 2;
          const radiY = (Math.abs(Math.sin(rotacio)) * posicio.amplada + Math.abs(Math.cos(rotacio)) * posicio.alcada) / 2;
          visible = centreX + radiX > 0 && centreX - radiX < amplada && centreY + radiY > 0 && centreY - radiY < alcada;
        }
        if (visible) {
          ctx.save();
          ctx.translate(posicio.x, posicio.y);
          ctx.rotate(posicio.girCamera);
          ctx.translate(posicio.dx, posicio.dy);
          ctx.rotate(posicio.girImatge);
          ctx.drawImage(imatge, -posicio.amplada / 2, -posicio.alcada / 2, posicio.amplada, posicio.alcada);
          ctx.restore();
        }
        const rumb = "Rumb " + orientacio.rumb.toFixed(1) + "° · Elevació " + orientacio.inclinacio.toFixed(1) + "°";
        informa(visible ? rumb : rumb + " · Imatge fora del visor", {preparat:true,visible});
      } else {
        informa(missatgeSensor || "Esperant la brúixola.", {preparat:false,visible:false});
      }
      marc = requestAnimationFrame(dibuixa);
    }

    function atura() {
      sessio++;
      iniciat = false;
      cancelAnimationFrame(marc);
      sensor.atura();
      camera.atura();
      orientacio = null;
      missatgeSensor = "";
      ctx.clearRect(0,0,canvas.width,canvas.height);
    }

    return {
      atura,
      actualitza(valors) { parametres = ajustosValids(valors); },
      async inicia() {
        if (iniciat) return;
        iniciat = true;
        const id = ++sessio;
        try {
          if (!await demanaOrientacio()) throw Error("Cal accés a la brúixola.");
          if (id !== sessio) return;
          if (!await camera.inicia() || id !== sessio) return;
          sensor.inicia();
          marc = requestAnimationFrame(dibuixa);
        } catch (e) {
          if (id !== sessio) return;
          atura();
          throw e;
        }
      }
    };
  }

  globalThis.MotorIllusions = Object.freeze({
    controls, ajustosValids, projecta, creaVisor, creaCamera, creaOrientacio, demanaOrientacio,
    diferencia, horitzontal, projeccio:Object.freeze({campVertical, ampladaRelativa})
  });
})();
