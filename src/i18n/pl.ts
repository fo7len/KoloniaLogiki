export const pl = {
  app: {
    title: 'Kolonia Logiki',
  },
  common: {
    close: 'Zamknij',
  },
  menu: {
    tagline: 'Ożyw kolonię na Marsie za pomocą bramek logicznych.',
    campaign: 'Kampania',
    campaignDesc: 'Wprowadzenie do bramek logicznych: proste zadania na Marsie.',
    sandbox: 'Sandbox',
    sandboxDesc: 'Buduj własne układy i sprawdzaj, jak działają.',
    settings: 'Ustawienia',
  },
  settings: {
    title: 'Ustawienia',
    language: 'Język',
    view: 'Układ sandboxa',
    viewMode: {
      layers: 'Warstwy',
      split: 'Obok siebie',
    },
    viewHint: {
      layers: 'Powierzchnia i podziemie z logiką leżą jedno nad drugim. Przełączasz je przyciskiem albo klawiszem Q.',
      split: 'Powierzchnię i podziemie z logiką widać obok siebie, na tej samej siatce.',
    },
  },
  sandbox: {
    menu: 'Menu',
    toolbox: 'Przybornik',
    undo: 'Cofnij',
    redo: 'Ponów',
    delete: 'Usuń zaznaczone',
    rotate: 'Obróć',
    clear: 'Wyczyść wszystko',
    view: 'Widok',
    boardLabel: 'Plansza do budowania układów',
    hintTitle: 'Tu sterujesz maszynami',
    hint: 'Każda maszyna sterowana logiką ma tu swój klocek. Połącz je przewodem: przeciągnij od kółka jednego klocka do kółka drugiego (albo kliknij jedno kółko, a potem drugie). Bramki z przybornika zmieniają sygnał po drodze.',
    oscillating: 'W układzie powstała pętla, w której sygnał bez końca się zmienia. Elementy oznaczone znakiem ~ nie mogą się ustabilizować.',
    stateOn: 'włączony',
    stateOff: 'wyłączony',
    layer: {
      surface: 'Powierzchnia',
      underground: 'Podziemie',
    },
    layerSwitch: 'Zmień piętro (Q)',
    zoomIn: 'Przybliż',
    zoomOut: 'Oddal',
    zoomFit: 'Cały widok',
  },
  hand: {
    drop: 'Odłóż (wróć do zaznaczania)',
  },
  bubble: {
    linked: 'Przejdź do powiązanego (maszyna ↔ jej klocek w podziemiu)',
    label: 'Czynności zaznaczonego elementu',
  },
  rail: {
    label: 'Pasek narzędzi',
    tools: 'Narzędzia',
    actions: 'Czynności',
    rotate: 'Obróć',
    delete: 'Usuń',
    undo: 'Cofnij',
    redo: 'Ponów',
    clear: 'Wyczyść',
  },
  crateEvent: {
    delivered: '+1 #{{no}}',
    refusedOrder: '#{{no}} nie pasuje do zamówienia',
  },
  notice: {
    levelLocked: 'Tego nie zmienisz: maszyny, skałę i układ pokazowy ustawił autor poziomu. Dokładasz tylko własne klocki.',
    levelLimit: 'W tym poziomie nie postawisz więcej klocków tego rodzaju.',
    rock: 'Przewód nie przejdzie przez skałę.',
    occupied: 'To pole jest zajęte.',
    machine: 'Pod maszyną leży jej klocek. Wybierz inne pole.',
    outside: 'To miejsce jest poza planszą.',
    logicBelow: 'Pod tym polem leżą klocki logiki. Przesuń je najpierw.',
    wireCut: 'Przewody tej maszyny przeszłyby przez skałę. Najpierw je odłącz.',
    noRoom: 'Brak miejsca. Zrób więcej wolnych pól obok klocka.',
    rockBlocked: 'Skała nie może przeciąć przewodu ani leżeć na klocku.',
  },
  group: {
    title: 'Zaznaczona grupa',
    count: 'Zaznaczono: {{count}}',
    delete: 'Usuń',
    copy: 'Kopiuj',
    paste: 'Wklej',
    duplicate: 'Powiel',
    hint: 'Przeciągnij jedną z zaznaczonych rzeczy, żeby przesunąć całą grupę (maszyny jadą razem ze swoimi klockami w podziemiu). Ramka: przeciągnij po pustym miejscu. Shift+klik dodaje albo usuwa rzecz.',
  },
  underground: {
    label: 'Podziemie z logiką',
    tools: {
      select: {
        name: 'Zaznacz',
        desc: 'Przesuwaj klocki i łącz piny przewodami.',
      },
      ROCK: {
        name: 'Skała',
      },
      UNROCK: {
        name: 'Gumka',
        desc: 'Zdejmuje klocek albo skałę z pola (przeciągnij po kilku polach).',
      },
      KNIFE: {
        name: 'Nożyk',
        desc: 'Przeciągnij linię przez przewody, żeby je przeciąć.',
      },
    },
  },
  toolbox: {
    tab: {
      world: 'Powierzchnia',
      logic: 'Podziemie',
    },
    transport: 'Transport',
    sensors: 'Czujniki',
    io: 'Wejścia i wyjścia',
    gates: 'Bramki',
    moreGates: 'Bramki złożone',
    build: 'Budowa',
    moving: 'Ruch pojemników',
    numbers: 'Zmiana liczb',
  },
  machines: {
    PISTON: {
      name: 'Tłok',
    },
    ARM: {
      name: 'Ramię',
    },
    CONVEYOR: {
      name: 'Taśmociąg',
    },
    DISPENSER: {
      name: 'Dok',
    },
    STORAGE: {
      name: 'Magazyn',
    },
    SCANNER: {
      name: 'Skaner',
    },
    STAMPER: {
      name: 'Stempel',
    },
    ADDER: {
      name: 'Sumator',
    },
    RADAR: {
      name: 'Radar',
    },
  },
  crate: {
    valueLabel: 'Liczba na pojemniku',
    present: 'jest',
  },
  inspector: {
    anyValue: 'Każda liczba',
    newCrate: 'Nowy pojemnik',
    pick: 'Pojemniki, spośród których dok losuje',
    order: 'Zamówienie magazynu',
    title: 'Ustawienia elementu',
    timerOn: 'Włączony przez (kroki)',
    timerOff: 'Wyłączony przez (kroki)',
    less: 'Mniej',
    more: 'Więcej',
    typeValue: 'Dotknij, żeby wpisać liczbę.',
    delay: 'Opóźnienie (kroki)',
    buttonHold: 'Czas wciśnięcia (kroki)',
    inputs: 'Liczba wejść',
    swap: 'Zamień na',
  },
  world: {
    label: 'Świat kolonii',
    roleDescription: 'siatka do budowania',
    crate: 'pojemnik',
    empty: 'puste pole',
    radarCount: 'wykryte pojemniki: {{count}}',
    hintTitle: 'Zbuduj coś, co działa!',
    hint: 'Wybierz maszynę w przyborniku i kliknij pole albo przeciągnij ją na świat. Klawisz R obraca zaznaczoną maszynę. Potem połącz maszyny w podziemiu (⛏) i naciśnij Start.',
    tools: {
      select: {
        name: 'Zaznacz',
        desc: 'Kliknij maszynę albo pojemnik, żeby go zaznaczyć i przesunąć.',
      },
      CRATE: {
        name: 'Pojemnik',
      },
      WALL: {
        name: 'Ściana',
      },
      ERASE: {
        name: 'Gumka',
        desc: 'Zdejmuje pojemnik, maszynę albo ścianę z pola.',
      },
    },
  },
  run: {
    label: 'Sterowanie światem',
    play: 'Start',
    pause: 'Pauza',
    step: 'Krok',
    reset: 'Od nowa',
    speed: 'Prędkość',
    delivered: 'Dostarczone do magazynów',
  },
  components: {
    SWITCH: {
      name: 'Przełącznik',
    },
    PUSH: {
      name: 'Przycisk',
    },
    LAMP: {
      name: 'Lampka',
    },
    TIMER: {
      name: 'Zegar',
    },
    DELAY: {
      name: 'Opóźniacz',
    },
    AND: {
      name: 'Bramka I (AND)',
    },
    OR: {
      name: 'Bramka LUB (OR)',
    },
    NOT: {
      name: 'Bramka NIE (NOT)',
    },
    NAND: {
      name: 'Bramka NIE-I (NAND)',
    },
    NOR: {
      name: 'Bramka NIE-LUB (NOR)',
    },
    XOR: {
      name: 'Bramka ALBO (XOR)',
    },
    XNOR: {
      name: 'Bramka NIE-ALBO (XNOR)',
    },
  },
  gate: {
    AND: 'I',
    OR: 'LUB',
    NOT: 'NIE',
    NAND: 'NIE-I',
    NOR: 'NIE-LUB',
    XOR: 'ALBO',
    XNOR: 'NIE-ALBO',
  },
  campaign: {
    title: 'Kampania',
    restart: 'Od nowa',
    goal: 'Zadanie',
    next: 'Następny poziom',
    noParts: 'W tym poziomie maszyny już stoją. Zejdź do podziemia i połącz je logiką.',
    left: 'zostało: {{count}}',
  },
  check: {
    done: 'Zadanie wykonane!',
    logic: 'Nie działa przy: {{row}}.',
    storage: 'Pojemnik {{value}} trafił do złego magazynu.',
    refused: 'Magazyn nie przyjął pojemnika {{value}}.',
    progress: 'Dostarczone: {{done}} z {{need}}',
    top: 'górny pojemnik',
    bottom: 'dolny pojemnik',
  },
  levels: {
    'bramka-i': {
      title: 'Bramka I',
      goal: 'Taśma jedzie tylko wtedy, gdy oba przełączniki są włączone.',
    },
    'bramka-nie': {
      title: 'Bramka NIE',
      goal: 'Taśma jedzie, dopóki przełącznik STOP jest wyłączony.',
    },
    'start-stop': {
      title: 'Start i stop',
      goal: 'Taśma jedzie, gdy START jest włączony, a STOP wyłączony.',
    },
    'zbuduj-lub': {
      title: 'Zbuduj LUB',
      goal: 'Taśmę może uruchomić przełącznik A albo B – wystarczy jeden.',
    },
    'dwa-przyciski': {
      title: 'Dwa przyciski',
      goal: 'Dok wydaje pojemnik po wciśnięciu przycisku A lub B.',
    },
    skaner: {
      title: 'Skaner',
      goal: 'Jedynki odłóż na bok, resztę puść do magazynu.',
    },
    trojki: {
      title: 'Trójki',
      goal: 'Trójki odłóż na bok.',
    },
    stempel: {
      title: 'Stempel',
      goal: 'Każdy pojemnik ma dojechać do magazynu jako piątka.',
    },
    'zbuduj-albo': {
      title: 'Zbuduj ALBO',
      goal: 'Na bok trafiają jedynki i dwójki, a zera i trójki jadą prosto.',
    },
    wybor: {
      title: 'Wybór',
      goal: 'Przełącznik A wybiera, co odłożyć na bok: wyłączony – jedynki, włączony – dwójki.',
    },
    'plus-jeden': {
      title: 'Plus jeden',
      goal: 'Każdy pojemnik ma wyjechać o jeden większy.',
    },
    'zbuduj-sumator': {
      title: 'Zbuduj sumator',
      goal: 'Na górnym pojemniku odbij sumę obu pojemników.',
    },
    sumator: {
      title: 'Sumator',
      goal: 'Z każdej pary pojemników zrób jeden z ich sumą.',
    },
    'plus-minus': {
      title: 'Plus i minus',
      goal: 'Nieparzyste liczby z dolnego doku odejmuj, parzyste dodawaj.',
    },
    'zbuduj-nie-lub': {
      title: 'Zbuduj NIE-LUB',
      goal: 'Zera odłóż na bok.',
    },
    'zbuduj-nie-i': {
      title: 'Zbuduj NIE-I',
      goal: 'Taśma staje dopiero, gdy włączysz oba przełączniki STOP.',
    },
    'zbuduj-nie-albo': {
      title: 'Zbuduj NIE-ALBO',
      goal: 'Na bok trafiają zera i trójki.',
    },
    zegar: {
      title: 'Zegar',
      goal: 'Dok ma sam wydawać pojemniki, jeden po drugim.',
    },
    radar: {
      title: 'Radar',
      goal: 'Ostatnia taśma rusza dopiero, gdy radar widzi co najmniej 4 pojemniki.',
    },
    pomiar: {
      title: 'Pomiar',
      goal: 'Na każdym pojemniku wyjeżdżającym z taśmy odbij, ile pojemników zostało za nim.',
    },
    opozniacz: {
      title: 'Opóźniacz',
      goal: 'Skaner stoi dwa pola przed tłokiem: dwójki zepchnij, gdy dojadą do tłoka.',
    },
    final: {
      title: 'Finał',
      goal: 'Z par pojemników zrób sumy; sumy większe niż 7 odłóż na bok.',
    },
  },
};
