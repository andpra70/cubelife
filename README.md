# Kinetic Lab — Atlante Interattivo dei Movimenti 3D

Applicazione interattiva **React + Vite + TypeScript** (compatibile con **Bun**) dedicata allo studio pratico del *game feel* e delle **23 meccaniche di movimento 3D** illustrate nella tavola di riferimento allegata.

Combina:
- **Fisica reale 3D** con **Rapier 3D (`@dimforge/rapier3d-compat`)**: collider box, rampe *trimesh*, profilo collinare curvo per doppio *raycast* di pendenza, piattaforma *lift* cinematica e interrogazioni *raycast* in tempo reale per aderenza, *vaulting*, *wall kick* e *wall run*.
- **Motore grafico Three.js PBR**: illuminazione studio a 3 punti, riflessioni ambientali procedurali (`RoomEnvironment`), texture procedurali senza dipendenze esterne, contorni architetturali (`EdgesGeometry`), particelle di polvere istanziate (`InstancedMesh`) e archi *motion matching* puntinati.
- **Modalità Raytracer opzionale (WebGPU WGSL / WebGL2 GLSL)**: shader di raytracing analitico in tempo reale con ombre nette, riflessioni Fresnel su pavimento e cubo, e *fallback* automatico a WebGL2 GLSL se WebGPU non è disponibile nel browser.

---

## Avvio rapido con Bun (o npm)

```bash
# Installa le dipendenze con Bun
bun install

# Avvia il server di sviluppo Vite
bun run dev

# Build di produzione
bun run build

# Controllo dei tipi TypeScript
bun run lint
```

Con `npm`:
```bash
npm install
npm run dev
npm run build
```

---

## Le 23 meccaniche incluse

| # | Meccanica | Categoria | Principio implementato |
|---|---|---|---|
| 01 | **Turn in place** | Locomozione | Anticipazione del peso, inclinazione laterale e assestamento morbido durante la rotazione sul posto. |
| 02 | **Motion matching** | Locomozione | Campionamento di 5 traiettorie future candidate con evidenziazione dinamica del ramo a costo minimo. |
| 03 | **Slope alignment** | Locomozione | Doppio *raycast* Rapier (anteriore e posteriore) su profilo curvo con smorzamento esponenziale del *pitch*. |
| 04 | **Independent facing** | Locomozione | *Strafe* orbitale attorno a un bersaglio mantenendo lo sguardo/freccia direzionale bloccati su di esso. |
| 05 | **Analog speed** | Locomozione | Curva di risposta non lineare che riserva ampio margine alla camminata lenta fino al bordo. |
| 06 | **Quick turns** | Locomozione | Inversione secca su `dot(input, vel) < -0.48` con derapata e sbuffo di polvere. |
| 07 | **Air steering** | Locomozione | Correzione laterale della traiettoria in volo preservando la velocità orizzontale in ingresso. |
| 08 | **Running start** | Salti | Trasferimento dello slancio della corsa allo stacco per coprire vuoti più ampi. |
| 09 | **Pivot jump** | Salti | Finestra di salto su inversione di direzione con boost verticale (+18%) e *burst* di polvere. |
| 10 | **Jump chaining** | Salti | Finestra ritmica post-atterraggio (`280–340ms`) con altezza progressiva (`1.0× → 1.18× → 1.38×`). |
| 11 | **Hold for height** | Salti | Taglio della velocità verticale al rilascio anticipato (*short hop* vs *full jump*). |
| 12 | **Slide jump** | Acrobazie | *Cancel* della scivolata in un salto rasoterra che conserva `1.32×` della velocità orizzontale. |
| 13 | **Dive & roll** | Acrobazie | Tuffo aereo inclinato che all’impatto col suolo si chiude in una capriola fluida a 360° verso la corsa. |
| 14 | **Ramp launch** | Acrobazie | Proiezione del vettore velocità lungo la tangente della rampa restituita dalla normale Rapier. |
| 15 | **Landing slide** | Acrobazie | *Input buffer* di scivolata durante la caduta per schiacciare il profilo e passare sotto varchi bassi. |
| 16 | **Vaulting** | Acrobazie | Doppio *raycast* frontale (basso/alto) che supera gli ostacoli bassi senza azzerare la velocità. |
| 17 | **Wall kick** | Percorsi | Rimbalzo elastico tra pareti verticali parallele lungo la normale del muro rilevata da Rapier. |
| 18 | **Lift momentum** | Percorsi | Somma della velocità verticale della piattaforma cinematica in salita al salto del giocatore. |
| 19 | **Swing release** | Percorsi | Pendolo fisico (`θ″ = -(g/L)sin θ`) con rilascio tangenziale che conserva velocità e direzione. |
| 20 | **Carve a turn** | Percorsi | Inclinazione (*roll/bank*) proporzionale alla curvatura istantanea della pista con rientro dolce in asse. |
| 21 | **Wall run** | Percorsi | Corsa orizzontale su parete verticale con gravità ridotta (18%) e *tilt* verso l’esterno. |
| 22 | **Rail transfer** | Percorsi | Estensione *coyote time* logica e visiva oltre la fine del tubo per salti tardivi fluidi sul rail successivo. |
| 23 | **Chaining moves** | Chaining | Percorso completo continuo: **Ramp launch → Dive → Landing slide → Vault → Rail transfer → Swing release**. |

---

## Controlli manuali

Ogni stazione parte in modalità **Auto-demo** in loop continuo. Basta premere un tasto di movimento o selezionare **Manuale** nel dock per prendere subito il controllo diretto:

- **`WASD` / `Frecce`** — Movimento (con velocità analogica e curve)
- **`Spazio`** — Salta / Tieni premuto per maggiore altezza / Rilascia pendolo / Stacca dal muro
- **`Shift` / `C`** — Scivolata a terra (*slide*) o tuffo in aria (*dive*)
- **`E`** — Aggancia il cavo del pendolo (*swing*)
- **`F`** — Attiva/disattiva blocco direzione (*Independent facing*)
- **`Ctrl`** — Simula mezza corsa dello stick analogico (camminata lenta)
- **`R`** — Ripristina la stazione corrente
- **`H`** — Nascondi / mostra il dock dei comandi

---

## Architettura del progetto

```text
src/
├── data/
│   └── mechanics.ts          # Catalogo completo delle 23 meccaniche, testi esplicativi e camera framing
├── physics/
│   ├── types.ts              # Tipi condivisi tra fisica, renderer, raytracer e UI
│   ├── courseLayouts.ts      # Layout parametrici 3D per tutte le 23 stazioni
│   ├── rapierWorld.ts        # Wrapper Rapier 3D WASM (collider, trimesh, lift cinematico, raycast)
│   └── movementController.ts # Macchina a stati unificata + sequencer Auto-demo
├── engine/
│   ├── proceduralTextures.ts # Texture procedurali Canvas (griglia blueprint e micro-grana)
│   ├── characterModel.ts     # Personaggio composito 8 parti (cubo smussato, freccia, visore, pattini)
│   ├── dustAndTrails.ts      # Pool InstancedMesh di polvere, archi Motion Matching e vettori raycast
│   ├── threeStudio.ts        # Motore Three.js PBR (RoomEnvironment, 3-point light, EdgesGeometry, camera)
│   ├── raytracerEngine.ts    # Raytracer opzionale WebGPU WGSL + fallback automatico WebGL2 GLSL
│   └── soundEffects.ts       # Effetti sonori procedurali Web Audio API
├── components/
│   ├── ControlDock.tsx       # Dock inferiore unificato e richiudibile con parametri live
│   ├── GuideDrawer.tsx       # Scheda esplicativa per ogni singola meccanica
│   └── ReferenceModal.tsx    # Tavola di riferimento interattiva con l'immagine originale
└── App.tsx                   # Orchestrazione loop di simulazione, input, HUD e modali
```

---

## Dettagli tecnici

### Come funziona il Raytracer WebGPU (con fallback WebGL2)
Premendo il pulsante **`Three.js PBR`** nel dock inferiore si attiva il **Raytracer analitico in tempo reale**:
1. Se il browser supporta **`navigator.gpu`**, viene inizializzata una pipeline **WebGPU** con shader **WGSL** (`vs_main` / `fs_main`) che traccia raggi per pixel su pavimento infinito a griglia, scatole ostacolo, sfera bersaglio e cubo personaggio orientato, calcolando **ombre nette** e **riflessione speculare Fresnel**.
2. Se WebGPU non è disponibile o disabilitato, lo stesso shader viene eseguito automaticamente in **WebGL2 GLSL** (`webgl2-sdf`), garantendo continuità visiva su qualsiasi dispositivo.

### Parametri fisici modificabili in tempo reale
Aprire **Parametri** nel dock per regolare istantaneamente:
- **Gravità** (`14–34 m/s²`)
- **Velocità base** (`5–14 m/s`)
- **Air steering** (`10%–140%`)
- **Hold jump boost** (`0.4×–1.5×`)
- **Rail coyote time** (`50–450 ms`)
- **Soglia walk analogica** (`18%–60%`)
