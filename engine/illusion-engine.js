"use strict";

(() => {
  const rad = Math.PI / 180;
  const normalitza = angle => (angle % 360 + 360) % 360;
  const diferencia = (a, b) => normalitza(a - b + 180) - 180;
  const limita = (valor, min, max) => Math.min(max, Math.max(min, valor));
  const campVertical = 60;
  const ampladaRelativa = 0.64;
  const controls = Object.freeze({
    camp: Object.freeze({min: 35, max: 95, pas: 0.5, inicial: campVertical}),
    pivot: Object.freeze({min: 0, max: 100, pas: 1, inicial: 50}),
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
      let factor = anterior ? pes() : 1;
      // El visor reacciona de pressa als girs intencionats i filtra el soroll en repòs.
      if (anterior && filtraGir) {
        const canvi = Math.hypot(diferencia(angle, anterior.angle), altura - anterior.altura, diferencia(gir, anterior.gir));
        const temps = limita(Date.now() - anterior.hora, 4, 100);
        const resposta = limita((canvi * 1000 / temps - 5) / 35, 0, 1);
        factor = 1 - Math.pow(1 - factor, temps / 16.67) * (1 - resposta);
      }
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

  // Projectem una direcció del món sobre els tres eixos de la càmera.
  function projecta(amplada, alcada, ancoratge, orientacio, ajustos, proporcio, aspecte = amplada / alcada) {
    const delta = diferencia(ancoratge.azimut + ajustos.horitzontal, orientacio.rumb) * rad;
    const elevacio = (ancoratge.elevacio + ajustos.vertical) * rad;
    const pitch = orientacio.inclinacio * rad;
    const nord = Math.cos(elevacio) * Math.cos(delta);
    const est = Math.cos(elevacio) * Math.sin(delta);
    const z = Math.sin(elevacio);
    const profunditat = nord * Math.cos(pitch) + z * Math.sin(pitch);
    if (profunditat < 0.1) return null;
    // El vídeo omple el visor amb object-fit:cover. La retallada també afecta la focal.
    const altVideo = Math.max(alcada, amplada / aspecte);
    const focal = altVideo / (2 * Math.tan((ajustos.camp ?? campVertical) * rad / 2));
    const dx = focal * est / profunditat;
    const dy = focal * (nord * Math.sin(pitch) - z * Math.cos(pitch)) / profunditat;
    const gir = orientacio.gir * rad;
    const ample = alcada * ampladaRelativa * ajustos.escala / 100;
    return {
      x:amplada / 2 + dx * Math.cos(gir) - dy * Math.sin(gir),
      y:alcada / 2 + dx * Math.sin(gir) + dy * Math.cos(gir),
      rotacio:gir + (ajustos.rotacio - (ancoratge.girLateral ?? 0)) * rad,
      amplada:ample, alcada:ample * proporcio, pivot:(ajustos.pivot ?? 50) / 100
    };
  }

  // Referència efímera del paisatge. Només comparem la lluminositat del vídeo, sense el PNG.
  function creaSeguiment(video) {
    const mostra = document.createElement("canvas");
    const ctx = mostra.getContext("2d", {willReadFrequently:true});
    const radi = 9, cerca = 25, marge = radi + cerca, costat = marge * 2 + 1;
    mostra.width = mostra.height = costat;
    let patro = null, instant = -1, correccio = null, girInicial = 0;
    function reinicia() {
      patro = correccio = null;
      instant = -1;
    }

    function segueix(pos, ample, alt, gir) {
      if (!ctx || !video.videoWidth || !video.videoHeight) return null;
      const escala = Math.min(1, 320 / ample);
      const zoom = Math.max(ample / video.videoWidth, alt / video.videoHeight);
      const x = Math.round(pos.x * escala), y = Math.round(pos.y * escala);
      if (x < marge || y < marge || x + marge >= ample * escala || y + marge >= alt * escala) {
        correccio = null;
        return null;
      }
      if (instant === video.currentTime) return correccio;
      instant = video.currentTime;
      const w = video.videoWidth * zoom, h = video.videoHeight * zoom;
      ctx.drawImage(video, marge - x + (ample - w) * escala / 2,
        marge - y + (alt - h) * escala / 2, w * escala, h * escala);
      const pixels = ctx.getImageData(0, 0, costat, costat).data;
      const gris = new Float32Array(costat * costat);
      for (let i = 0; i < gris.length; i++) gris[i] = pixels[4 * i + 1];
      if (!patro) {
        const valors = [];
        for (let j = -radi; j <= radi; j++) {
          for (let i = -radi; i <= radi; i++) valors.push(gris[(marge + j) * costat + marge + i]);
        }
        const mitjana = valors.reduce((a,b) => a+b, 0) / valors.length;
        const norma = Math.sqrt(valors.reduce((s,v) => s + (v - mitjana) ** 2, 0));
        if (norma < 9 * Math.sqrt(valors.length)) return null;
        patro = valors.map(v => (v - mitjana) / norma);
        girInicial = gir;
      }
      // Correlació normalitzada. Rebutgem patrons ambigus, plans o massa diferents.
      const angle = (gir - girInicial) * rad;
      const offsets = [];
      for (let j = -radi; j <= radi; j++) {
        for (let i = -radi; i <= radi; i++) {
          offsets.push(Math.round(i * Math.cos(angle) - j * Math.sin(angle)) +
            costat * Math.round(i * Math.sin(angle) + j * Math.cos(angle)));
        }
      }
      const limit = marge - Math.ceil(Math.SQRT2 * radi);
      let millor = -1, mx = 0, my = 0;
      const candidats = [];
      for (let j = -limit; j <= limit; j++) {
        for (let i = -limit; i <= limit; i++) {
          const centre = (marge + j) * costat + marge + i;
          let suma = 0, quadrats = 0, producte = 0;
          for (let n = 0; n < patro.length; n++) {
            const v = gris[centre + offsets[n]];
            suma += v;
            quadrats += v * v;
            producte += patro[n] * v;
          }
          const energia = quadrats - suma * suma / patro.length;
          if (energia < 25 * patro.length) continue;
          const valor = producte / Math.sqrt(energia);
          candidats.push({i,j,valor});
          if (valor > millor) { millor = valor; mx = i; my = j; }
        }
      }
      const ambigu = candidats.some(c => c.valor > millor - 0.045 && (c.i-mx)**2 + (c.j-my)**2 > 9);
      correccio = millor >= 0.78 && !ambigu ? {x:(x + mx) / escala, y:(y + my) / escala} : null;
      return correccio;
    }
    return {segueix, reinicia, tePatro:() => patro !== null};
  }

  // Els jocs i l'eina poden obrir el mateix visor a partir de la mateixa fitxa exportada.
  function creaVisor({video, canvas, ancoratge, ajustos, imatge, fixaVisual = false, informa = () => {}}) {
    const ctx = canvas.getContext("2d");
    const camera = creaCamera(video);
    const seguiment = creaSeguiment(video);
    let parametres = ajustosValids(ajustos);
    let orientacio = null, missatgeSensor = "", marc = 0, sessio = 0, iniciat = false;
    let referencia = null, pendent = false, provaSuperada = false;
    function reiniciaReferencia() {
      seguiment.reinicia();
      referencia = null;
      pendent = provaSuperada = false;
    }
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
        const posicio = projecta(amplada, alcada, ancoratge, orientacio, parametres,
          imatge.naturalHeight / imatge.naturalWidth, video.videoWidth / video.videoHeight);
        let punt = null;
        if (posicio && amplada && alcada) {
          if (!fixaVisual || pendent || referencia) {
            punt = seguiment.segueix(posicio, amplada, alcada, orientacio.gir);
          }
          if (pendent && seguiment.tePatro() && punt) {
            referencia = orientacio;
            pendent = false;
          }
          if (referencia && punt && Math.hypot(diferencia(orientacio.rumb, referencia.rumb),
              orientacio.inclinacio - referencia.inclinacio, diferencia(orientacio.gir, referencia.gir)) >= 5) {
            provaSuperada = true;
          }
          const x = punt?.x ?? posicio.x, y = punt?.y ?? posicio.y;
          const cos = Math.cos(posicio.rotacio), sin = Math.sin(posicio.rotacio);
          const desplacament = (0.5 - posicio.pivot) * posicio.alcada;
          const centreX = x - sin * desplacament, centreY = y + cos * desplacament;
          const radiX = (Math.abs(cos) * posicio.amplada + Math.abs(sin) * posicio.alcada) / 2;
          const radiY = (Math.abs(sin) * posicio.amplada + Math.abs(cos) * posicio.alcada) / 2;
          visible = centreX + radiX > 0 && centreX - radiX < amplada && centreY + radiY > 0 && centreY - radiY < alcada;
          if (fixaVisual && referencia && !punt) visible = false;
          if (visible) {
            ctx.save();
            ctx.translate(x, y);
            ctx.rotate(posicio.rotacio);
            ctx.drawImage(imatge, -posicio.amplada / 2, -posicio.alcada * posicio.pivot, posicio.amplada, posicio.alcada);
            ctx.restore();
          }
        }
        let estat = visible ? "Previsualitzaci\u00f3 per br\u00faixola" : "Fora del visor";
        if (pendent) estat = "Busca textura al punt de suport o prem Fixar de nou";
        if (referencia) estat = punt ? "Refer\u00e8ncia visual seguida" : "Refer\u00e8ncia perduda. Torna a enquadrar-la";
        informa(estat, {preparat:true, visible, validable:visible && !!punt && provaSuperada});
      } else {
        informa(missatgeSensor || "Esperant la brúixola.", {preparat:false,visible:false});
      }
      marc = requestAnimationFrame(dibuixa);
    }

    function atura() {
      sessio++;
      iniciat = false;
      cancelAnimationFrame(marc);
      reiniciaReferencia();
      sensor.atura();
      camera.atura();
      orientacio = null;
      missatgeSensor = "";
      ctx.clearRect(0,0,canvas.width,canvas.height);
    }

    return {
      atura,
      fixaReferencia() {
        reiniciaReferencia();
        pendent = true;
      },
      actualitza(valors) {
        const nous = ajustosValids(valors);
        if (["horitzontal","vertical","camp"].some(clau => nous[clau] !== parametres[clau])) reiniciaReferencia();
        parametres = nous;
      },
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
