import { MechanicCategory, MechanicId, MechanicMeta } from '../physics/types';

export const MECHANIC_CATEGORIES: { id: MechanicCategory; label: string }[] = [
  { id: 'locomotion', label: 'Locomozione' },
  { id: 'jumps', label: 'Salti' },
  { id: 'acrobatics', label: 'Acrobazie' },
  { id: 'traversal', label: 'Percorsi' },
  { id: 'combo', label: 'Chaining' },
];

export const MECHANICS: MechanicMeta[] = [
  // Row 1
  {
    id: 'turn_in_place',
    index: 1,
    title: 'Turn in place',
    titleIt: 'Rotazione sul posto',
    category: 'locomotion',
    summary:
      'Sposta il peso del personaggio prima e durante la rotazione sul posto, evitando che ruoti rigido come su un perno.',
    gameFeel:
      'Anche nei giochi AAA si nota subito quando manca: anticipazione, tilt laterale e assestamento danno massa e credibilità al corpo.',
    implementation:
      'Si calcola la differenza angolare (delta yaw) rispetto alla direzione desiderata; il centro di massa si sposta lateralmente con smorzamento critico mentre il corpo ruota e si assesta a fine arco.',
    keyHint: 'WASD ruota sul posto · F lock',
    cameraOffset: [4.8, 3.6, 5.2],
    cameraTarget: [0, 0.7, 0],
    defaultSpeed: 0,
    highlights: ['Anticipazione del peso', 'Inclinazione dinamica', 'Assestamento morbido'],
  },
  {
    id: 'motion_matching',
    index: 2,
    title: 'Motion matching',
    titleIt: 'Corrispondenza pose',
    category: 'locomotion',
    summary:
      'Seleziona in tempo reale la traiettoria/posa più coerente con la velocità attuale e il percorso previsto dal giocatore.',
    gameFeel:
      'Riduce i tagli bruschi tra animazioni rigide. Combinato con inertial blending e lean procedurale rende la corsa organica.',
    implementation:
      'Ad ogni tick vengono campionate 5 curve future (sinistra, centro-sx, centro, centro-dx, destra) e confrontate per costo di posizione, direzione e velocità con lo stato attuale.',
    keyHint: 'WASD curva per vedere il ramo scelto',
    cameraOffset: [0, 5.2, 8.6],
    cameraTarget: [0, 0.8, -1.2],
    defaultSpeed: 6.5,
    highlights: ['Previsione traiettoria', 'Costo posa/velocità', 'Selezione ramo ottimale'],
  },
  {
    id: 'slope_alignment',
    index: 3,
    title: 'Slope alignment',
    titleIt: 'Allineamento pendenza',
    category: 'locomotion',
    summary:
      'Lancia due raycast (anteriore e posteriore) sul terreno per smussare il cambio di inclinazione su colline e dossi.',
    gameFeel:
      'Impedisce al personaggio di inclinare di scatto su spigoli o fluttuare con un lato fuori dal terreno.',
    implementation:
      'Due raggi verticali Rapier campionano l’altezza davanti (+d) e dietro (-d); l’angolo di pitch derivato da atan2(Δy, 2d) viene filtrato con damping esponenziale.',
    keyHint: 'A / D attraversa la collina',
    cameraOffset: [0, 3.8, 12.2],
    cameraTarget: [0, 1.0, 0],
    defaultSpeed: 6.0,
    highlights: ['Doppio raycast Rapier', 'Pitch smussato', 'Aderenza al profilo curvo'],
  },
  {
    id: 'independent_facing',
    index: 4,
    title: 'Independent facing',
    titleIt: 'Orientamento indipendente',
    category: 'locomotion',
    summary:
      'Permette di girare attorno a un bersaglio mantenendo lo sguardo e la mira agganciati su di esso.',
    gameFeel:
      'Fondamentale nel combattimento 3D (lock-on) e negli sparatutto twin-stick per separare la direzione del moto da quella dell’aim.',
    implementation:
      'Il vettore di velocità segue l’input del giocatore mentre facingYaw è calcolato da atan2(target - pos), disaccoppiato dal movimento orbitale.',
    keyHint: 'WASD strafe · F attiva/disattiva lock',
    cameraOffset: [5.5, 5.4, 7.2],
    cameraTarget: [0, 0.7, 0],
    defaultSpeed: 5.5,
    highlights: ['Lock-on bersaglio', 'Strafe circolare', 'Velocità e mira separate'],
  },
  // Row 2
  {
    id: 'analog_speed',
    index: 5,
    title: 'Analog speed',
    titleIt: 'Velocità analogica',
    category: 'locomotion',
    summary:
      'Lascia sufficiente margine sull’inclinazione dello stick per camminare piano fino al bordo senza scattare in corsa.',
    gameFeel:
      'Controllo preciso sui passaggi stretti e sul platforming lento: la differenza tra camminata prudente e sprint è palpabile.',
    implementation:
      'La curva di risposta rimappa l’input [0..1] con una zona morbida iniziale (esponente > 1) che dedica la prima metà corsa alla camminata di precisione.',
    keyHint: 'A / D muovi · Tieni Ctrl per camminata lenta',
    cameraOffset: [2.2, 3.6, 9.6],
    cameraTarget: [0, 0.8, 0],
    defaultSpeed: 4.5,
    highlights: ['Curva non lineare', 'Avvicinamento al bordo', 'Feedback proporzionale'],
  },
  {
    id: 'quick_turns',
    index: 6,
    title: 'Quick turns',
    titleIt: 'Cambio direzione rapido',
    category: 'locomotion',
    summary:
      'Inversione secca e reattiva della velocità opposta, con sbuffo di polvere e derapata controllata.',
    gameFeel:
      'Da usare con misura: se troppo aggressiva toglie naturalezza, ma ben dosata moltiplica la sensazione di reattività.',
    implementation:
      'Quando il prodotto scalare tra input e velocità scende sotto -0.5, applica un’accelerazione di frenata/inversione tripla ed emette particelle di attrito.',
    keyHint: 'A / D inverti direzione rapidamente',
    cameraOffset: [0, 4.2, 10.6],
    cameraTarget: [0, 0.6, 0],
    defaultSpeed: 9.0,
    highlights: ['Trigger dot < -0.5', 'Spinta di derapata', 'Reattività controllata'],
  },
  {
    id: 'air_steering',
    index: 7,
    title: 'Air steering',
    titleIt: 'Controllo in aria',
    category: 'locomotion',
    summary:
      'Consente al giocatore di correggere la traiettoria di atterraggio in volo senza perdere la velocità orizzontale acquisita.',
    gameFeel:
      'Evita l’effetto “blocco balistico rigido” e perdona piccoli errori di stacco prima di atterrare su piattaforme distanti.',
    implementation:
      'In volo la spinta laterale modifica la direzione del vettore velocità preservandone il modulo (clamp sulla magnitudine in ingresso) con autorità regolabile.',
    keyHint: 'A / D dirigi in volo · Spazio salta',
    cameraOffset: [0, 4.4, 11.8],
    cameraTarget: [0, 1.4, 0],
    defaultSpeed: 8.5,
    highlights: ['Preserva velocità avanti', 'Correzione laterale fine', 'Allineamento atterraggio'],
  },
  // Row 3
  {
    id: 'running_start',
    index: 8,
    title: 'Running start',
    titleIt: 'Rincorsa',
    category: 'jumps',
    summary:
      'Trasferisce l’inerzia accumulata correndo allo stacco, coprendo vuoti molto più ampi rispetto a un salto da fermo.',
    gameFeel:
      'Premia la preparazione dello spazio: una breve rincorsa dà subito senso di slancio e leggibilità della distanza.',
    implementation:
      'La velocità orizzontale all’istante dello stacco si somma al boost del salto; il salto da fermo non riceve il bonus di rincorsa.',
    keyHint: 'D rincorsa + Spazio prima del bordo',
    cameraOffset: [0, 3.8, 12.6],
    cameraTarget: [0, 1.5, 0],
    defaultSpeed: 9.6,
    highlights: ['Trasferimento slancio', 'Arco più lungo', 'Lettura del gap'],
  },
  {
    id: 'pivot_jump',
    index: 9,
    title: 'Pivot jump',
    titleIt: 'Salto in inversione',
    category: 'jumps',
    summary:
      'Salta mentre stai invertendo la direzione di corsa per convertire l’attrito del cambio in spinta verticale e slancio opposto.',
    gameFeel:
      'Classico segreto dei platformer 3D: rende gli scontri e i cambi di rotta esplosivi invece che lenti.',
    implementation:
      'Se viene premuto Jump dentro la finestra di quick_turn (0.25s), il salto applica un moltiplicatore verticale (+18%), rotazione di slancio e sbuffo di polvere.',
    keyHint: 'Inverti direzione (A/D) + Spazio',
    cameraOffset: [0, 3.8, 11.5],
    cameraTarget: [0, 1.4, 0],
    defaultSpeed: 9.0,
    highlights: ['Finestra su inversione', 'Boost altezza +18%', 'Burst particellare'],
  },
  {
    id: 'jump_chaining',
    index: 10,
    title: 'Jump chaining',
    titleIt: 'Catena di salti',
    category: 'jumps',
    summary:
      'Premendo di nuovo il salto appena tocchi terra, il salto successivo ottiene progressivamente più altezza (doppio/triplo salto).',
    gameFeel:
      'Crea un ritmo musicale tra atterraggio e ripartenza, premiando il tempismo del giocatore senza aggiungere pulsanti extra.',
    implementation:
      'Un timer di finestra post-atterraggio (0.28s) incrementa jumpChain da 1 → 2 → 3 scalando la velocità verticale iniziale (1.0x, 1.18x, 1.38x).',
    keyHint: 'Spazio ripetuto appena tocchi terra',
    cameraOffset: [0, 4.0, 12.2],
    cameraTarget: [0, 2.0, 0],
    defaultSpeed: 7.5,
    highlights: ['Finestra ritmica 280ms', 'Altezza progressiva x1.38', 'Contatore catena attivo'],
  },
  // Row 4
  {
    id: 'hold_for_height',
    index: 11,
    title: 'Hold for height',
    titleIt: 'Altezza variabile',
    category: 'jumps',
    summary:
      'Rilascia subito il pulsante di salto per un balzo corto, oppure tienilo premuto per superare un ostacolo più alto.',
    gameFeel:
      'Controllo istantaneo della quota: azzera la sensazione di galleggiare quando serve solo superare un gradino.',
    implementation:
      'Rilasciando Spazio mentre Vy > 0, la velocità verticale viene attenuata (moltiplicatore cut) o si applica gravità maggiore in salita.',
    keyHint: 'Tocca o tieni premuto Spazio',
    cameraOffset: [0, 3.8, 12.0],
    cameraTarget: [0, 1.7, 0],
    defaultSpeed: 6.5,
    highlights: ['Short hop / Full jump', 'Cut velocità al rilascio', 'Clearance calibrata'],
  },
  {
    id: 'slide_jump',
    index: 12,
    title: 'Slide jump',
    titleIt: 'Salto in scivolata',
    category: 'acrobatics',
    summary:
      'Salta mentre stai scivolando per convertire la velocità radente in un balzo basso e velocissimo oltre un vuoto.',
    gameFeel:
      'Una delle combo più amate negli action e FPS moderni: collega il movimento difensivo basso con l’esplosione offensiva.',
    implementation:
      'Durante lo stato slide la hitbox si abbassa; il jump cancella la scivolata ereditando 1.32x della velocità orizzontale con arco teso.',
    keyHint: 'Shift / C scivola → Spazio salta',
    cameraOffset: [0, 3.5, 11.8],
    cameraTarget: [0, 1.2, 0],
    defaultSpeed: 11.2,
    highlights: ['Cancel scivolata → salto', 'Boost orizzontale 1.32x', 'Arco rasoterra'],
  },
  {
    id: 'dive_roll',
    index: 13,
    title: 'Dive & roll',
    titleIt: 'Tuffo e capriola',
    category: 'acrobatics',
    summary:
      'Tuffati in avanti a mezz’aria e chiudi l’atterraggio in una capriola fluida per ripartire subito in corsa senza fermarti.',
    gameFeel:
      'Elimina la penalità brusca di un atterraggio pesante e trasforma l’impatto in continuità cinematica.',
    implementation:
      'Premendo Shift/C in aria si entra nello stato dive (pitch avanti + spinta); all’impatto col suolo si attiva una rotazione di 360° (roll) che conserva l’inerzia.',
    keyHint: 'Spazio poi Shift / C in aria',
    cameraOffset: [0, 3.8, 12.6],
    cameraTarget: [0, 1.2, 0],
    defaultSpeed: 9.8,
    highlights: ['Dive aereo inclinato', 'Capriola 360° a terra', 'Rientro fluido in run'],
  },
  // Row 5
  {
    id: 'ramp_launch',
    index: 14,
    title: 'Ramp launch',
    titleIt: 'Lancio su rampa',
    category: 'acrobatics',
    summary:
      'Lascia la rampa mantenendo la direzione tangente alla superficie: più la rampa è ripida, più in alto ti proietta.',
    gameFeel:
      'Rispetta l’aspettativa fisica del giocatore invece di appiattire artificialmente il distacco lungo la sola asse orizzontale.',
    implementation:
      'La normale della rampa restituita dal raycast Rapier definisce la tangente t; in uscita la velocità v viene proiettata su t mantenendo il modulo.',
    keyHint: 'D corri su per la rampa · Spazio optional',
    cameraOffset: [0, 4.0, 13.0],
    cameraTarget: [0.5, 1.8, 0],
    defaultSpeed: 10.6,
    highlights: ['Proiezione tangente', 'Angolo variabile rampa', 'Conservazione modulo'],
  },
  {
    id: 'landing_slide',
    index: 15,
    title: 'Landing slide',
    titleIt: 'Scivolata in atterraggio',
    category: 'acrobatics',
    summary:
      'Atterra direttamente in scivolata per passare fluido sotto un architrave o un varco basso senza spezzare il ritmo.',
    gameFeel:
      'Permette sequenze verticali e orizzontali serrate: si cade da una quota alta e si prosegue orizzontalmente al millimetro.',
    implementation:
      'Tenendo premuto Shift/C prima del contatto al suolo (buffer di atterraggio), il personaggio si schiaccia subito (altezza 0.45x) passando sotto la trave bassa.',
    keyHint: 'Tieni Shift / C durante la discesa',
    cameraOffset: [0, 3.4, 11.8],
    cameraTarget: [0, 1.4, 0],
    defaultSpeed: 9.8,
    highlights: ['Input buffer in volo', 'Squash profilo basso', 'Attraversamento varco'],
  },
  {
    id: 'vaulting',
    index: 16,
    title: 'Vaulting',
    titleIt: 'Scavalcamento',
    category: 'acrobatics',
    summary:
      'Supera automaticamente o con un tocco gli ostacoli bassi senza dover rallentare per misurare un salto perfetto.',
    gameFeel:
      'Dà fluidità da parkour: lo sguardo resta in avanti e il ritmo della corsa non si spezza su muretti o casse.',
    implementation:
      'Un raycast frontale a mezza altezza rileva ostacoli entro la soglia di vault (≤ 1.35m) con aria libera sopra, eseguendo una parabola controllata con rotazione.',
    keyHint: 'D corri verso il blocco basso',
    cameraOffset: [0, 3.4, 11.2],
    cameraTarget: [0, 1.2, 0],
    defaultSpeed: 9.2,
    highlights: ['Rilevazione raycast frontale', 'Parabola automatica', 'Zero perdita velocità'],
  },
  // Row 6
  {
    id: 'wall_kick',
    index: 17,
    title: 'Wall kick',
    titleIt: 'Rimbalzo a muro',
    category: 'traversal',
    summary:
      'Salta contro una parete verticale dentro un pozzo tra due muri per rimbalzare verso l’alto e verso la parete opposta.',
    gameFeel:
      'Sfrutta le pareti come trampolini verticali leggibili, dando un forte senso di impatto e ritmo alternato.',
    implementation:
      'Raycast laterali Rapier rilevano la normale del muro (n); al comando jump si imposta v = n·kickOut + up·kickUp con breve blocco di sterzata.',
    keyHint: 'Spazio vicino al muro per rimbalzare',
    cameraOffset: [0, 4.4, 12.6],
    cameraTarget: [0, 2.8, 0],
    defaultSpeed: 6.5,
    highlights: ['Doppio muro verticale', 'Riflesso sulla normale', 'Salita a zig-zag'],
  },
  {
    id: 'lift_momentum',
    index: 18,
    title: 'Lift momentum',
    titleIt: 'Inerzia dell’ascensore',
    category: 'traversal',
    summary:
      'Somma la velocità verticale della piattaforma mobile al tuo salto per raggiungere sporgenze altrimenti irraggiungibili.',
    gameFeel:
      'Premia il tempismo: saltare mentre il lift sale amplifica lo stacco; saltare quando scende trasmette il peso verso il basso.',
    implementation:
      'La piattaforma cinematica espone platformVelY. Quando grounded su di essa, il salto eredita jumpVel + platformVelY * 0.85.',
    keyHint: 'D + Spazio mentre la piattaforma sale',
    cameraOffset: [0, 4.4, 12.8],
    cameraTarget: [0, 2.4, 0],
    defaultSpeed: 7.4,
    highlights: ['Trasferimento velocità lift', 'Boost verticale sincrono', 'Raggiungimento quota alta'],
  },
  {
    id: 'swing_release',
    index: 19,
    title: 'Swing release',
    titleIt: 'Rilascio da pendolo',
    category: 'traversal',
    summary:
      'Conserva velocità e direzione tangente quando rilasci il cavo, permettendoti di scegliere tra altezza massima o massima distanza.',
    gameFeel:
      'Il piacere puro del pendolo fisico: un rilascio precoce proietta in alto, uno tardivo lancia in avanti oltre il vuoto.',
    implementation:
      'Durante lo swing l’angolo θ evolve con θ″ = -(g/L)sin(θ). Al rilascio si converte la velocità angolare in vettore tangente v = ωL·(-cosθ, sinθ).',
    keyHint: 'E aggancia · Spazio rilascia al picco',
    cameraOffset: [0, 4.2, 13.5],
    cameraTarget: [0, 2.8, 0],
    defaultSpeed: 7.0,
    highlights: ['Pendolo fisico reale', 'Rilascio tangenziale', 'Controllo altezza/gittata'],
  },
  // Row 7
  {
    id: 'carve_turn',
    index: 20,
    title: 'Carve a turn',
    titleIt: 'Piega in curva',
    category: 'traversal',
    summary:
      'Inclina il corpo verso l’interno nelle curve strette e torna dolcemente verticale sul rettilineo.',
    gameFeel:
      'Dà senso di aderenza e forza centrifuga (come snowboard, skate o moto) rendendo la guida sinuosa e appagante.',
    implementation:
      'La curvatura istantanea (dYaw/dt * speed) pilota il roll target con limitazione fisica, interpolato da una molla smorzata verso la verticale.',
    keyHint: 'A / D segui la pista curva',
    cameraOffset: [5.5, 5.6, 10.6],
    cameraTarget: [0, 0.8, 0],
    defaultSpeed: 9.8,
    highlights: ['Forza centrifuga simulata', 'Bank/roll dinamico', 'Ritorno dolce in asse'],
  },
  {
    id: 'wall_run',
    index: 21,
    title: 'Wall run',
    titleIt: 'Corsa sul muro',
    category: 'traversal',
    summary:
      'Corri in orizzontale lungo una parete verticale tra due piattaforme sfidando brevemente la gravità con scia di attrito.',
    gameFeel:
      'Trasforma le pareti in autostrade sospese: la telecamera e il corpo si inclinano allontanandosi leggermente dal muro.',
    implementation:
      'Quando in aria vicino a un muro con velocità frontale > soglia, la gravità si riduce al 18%, il roll si inclina di 24° e si può staccare con wall-jump.',
    keyHint: 'D salta accanto alla parete · Spazio stacca',
    cameraOffset: [0, 3.8, 12.6],
    cameraTarget: [0, 2.2, 0],
    defaultSpeed: 10.2,
    highlights: ['Gravità attenuata 18%', 'Inclinazione verso il vuoto', 'Uscita con wall-jump'],
  },
  {
    id: 'rail_transfer',
    index: 22,
    title: 'Rail transfer',
    titleIt: 'Trasferimento su rotaia',
    category: 'traversal',
    summary:
      'Estende logicamente la rotaia oltre il bordo fisico (coyote time) per permettere un salto tardivo fluido verso il rail successivo.',
    gameFeel:
      'Senza estensione fantasma, saltare un millesimo di secondo dopo la fine del tubo farebbe cadere il giocatore in modo frustrante.',
    implementation:
      'Quando il personaggio esce dal rail 1 resta attivo un timer coyoteTime (240ms, mostrato come prolungamento semitrasparente) che accetta ancora il salto verso il rail 2.',
    keyHint: 'D grind · Spazio salta anche appena oltre',
    cameraOffset: [0, 4.0, 12.4],
    cameraTarget: [0, 1.5, 0],
    defaultSpeed: 10.5,
    highlights: ['Coyote time 240ms', 'Estensione rail fantasma', 'Trasferimento fluido'],
  },
  // Row 8 (hero wide chaining panel)
  {
    id: 'chaining_moves',
    index: 23,
    title: 'Chaining moves',
    titleIt: 'Concatenazione mosse',
    category: 'combo',
    summary:
      'Un percorso continuo dove rampa, tuffo aereo, scivolata sotto trave, vault, grind su rail e swing condividono un’unica inerzia.',
    gameFeel:
      'È qui che nasce la magia: ogni singola tecnica si fonde nella successiva senza mai azzerare il momentum del giocatore.',
    implementation:
      'Macchina a stati unificata su motore fisico Rapier: le transizioni conservano il vettore velocità in ingresso con buffer di input e coyote time su ogni elemento.',
    keyHint: 'Auto-demo completa o prendi il controllo con WASD / Spazio / Shift',
    cameraOffset: [0, 5.2, 16.5],
    cameraTarget: [2.5, 1.8, 0],
    defaultSpeed: 10.6,
    highlights: ['Rampa → Dive → Slide', 'Vault → Rail transfer', 'Momentum unificato'],
  },
  {
    id: 'generated_course',
    index: 24,
    title: 'Generated course',
    titleIt: 'Percorso procedurale AI',
    category: 'combo',
    summary:
      'Percorso lungo e articolato generato proceduralmente con nastri trasportatori, mattoni da vault, ponti, ascensori, wall run, rail transfer, corde e traguardo finale.',
    gameFeel:
      'Un banco di prova completo dove un modello neurale locale WebGPU (con fallback CPU Float32) si auto-addestra con evoluzione neuro-politica per risolverlo senza errori.',
    implementation:
      'Rete MLP(12→20→4) valutata in parallelo via WGSL compute shader (o Float32Array CPU) con strategia evolutiva elitaria/CEM su rollout fisici headless.',
    keyHint: 'Usa il tab Generatore AI oppure gioca con WASD / Spazio / Shift / E',
    cameraOffset: [0, 4.8, 16.2],
    cameraTarget: [2.0, 2.0, 0],
    defaultSpeed: 10.6,
    highlights: ['Generazione procedurale', 'Auto-addestramento ML', 'Compute shader WebGPU'],
  },
];

export const MECHANIC_BY_ID: Record<MechanicId, MechanicMeta> = MECHANICS.reduce(
  (acc, item) => {
    acc[item.id] = item;
    return acc;
  },
  {} as Record<MechanicId, MechanicMeta>
);
