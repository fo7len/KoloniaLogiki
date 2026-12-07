export const en = {
  app: {
    title: 'Logic Colony',
  },
  common: {
    close: 'Close',
  },
  menu: {
    tagline: 'Bring a Mars colony to life with logic gates.',
    campaign: 'Campaign',
    campaignDesc: 'An introduction to logic gates: simple tasks on Mars.',
    sandbox: 'Sandbox',
    sandboxDesc: 'Build your own circuits and see how they work.',
    settings: 'Settings',
  },
  settings: {
    title: 'Settings',
    language: 'Language',
    view: 'Sandbox layout',
    viewMode: {
      layers: 'Layers',
      split: 'Side by side',
    },
    viewHint: {
      layers: 'The surface and the logic underground lie on top of each other. Switch between them with the button or the Q key.',
      split: 'The surface and the logic underground are shown side by side, on the same grid.',
    },
  },
  sandbox: {
    menu: 'Menu',
    toolbox: 'Toolbox',
    undo: 'Undo',
    redo: 'Redo',
    delete: 'Delete selected',
    rotate: 'Rotate',
    clear: 'Clear everything',
    view: 'View',
    boardLabel: 'Circuit building board',
    hintTitle: 'This is where you control the machines',
    hint: 'Every machine controlled by logic has its own block here. Connect them with a wire: drag from a circle on one block to a circle on another (or click one circle, then the other). Gates from the toolbox change the signal on the way.',
    oscillating: 'The circuit contains a loop where the signal keeps changing forever. Parts marked with ~ cannot settle.',
    stateOn: 'on',
    stateOff: 'off',
    layer: {
      surface: 'Surface',
      underground: 'Underground',
    },
    layerSwitch: 'Change level (Q)',
    zoomIn: 'Zoom in',
    zoomOut: 'Zoom out',
    zoomFit: 'Whole view',
  },
  hand: {
    drop: 'Put down (back to select)',
  },
  bubble: {
    linked: 'Go to the linked item (machine ↔ its block underground)',
    label: 'Actions for the selected item',
  },
  rail: {
    label: 'Tool bar',
    tools: 'Tools',
    actions: 'Actions',
    rotate: 'Rotate',
    delete: 'Delete',
    undo: 'Undo',
    redo: 'Redo',
    clear: 'Clear',
  },
  crateEvent: {
    delivered: '+1 #{{no}}',
    refusedOrder: '#{{no}} does not match the order',
  },
  notice: {
    levelLocked: 'You cannot change this: the machines, rock and demo circuit were set by the level author. You only add your own blocks.',
    levelLimit: 'You cannot place more parts of this kind in this level.',
    rock: 'A wire cannot go through rock.',
    occupied: 'This tile is taken.',
    machine: 'A machine block lies under the machine. Pick another tile.',
    outside: 'This place is outside the board.',
    logicBelow: 'There are logic blocks under this tile. Move them first.',
    wireCut: "This machine's wires would go through rock. Disconnect them first.",
    noRoom: 'Not enough room. Free some tiles next to the block.',
    rockBlocked: 'Rock cannot cut a wire or lie on a block.',
  },
  group: {
    title: 'Selected group',
    count: 'Selected: {{count}}',
    delete: 'Remove',
    copy: 'Copy',
    paste: 'Paste',
    duplicate: 'Duplicate',
    hint: 'Drag one of the selected things to move the whole group (machines take their underground blocks along). Box: drag over an empty spot. Shift+click adds or removes a thing.',
  },
  underground: {
    label: 'Logic underground',
    tools: {
      select: {
        name: 'Select',
        desc: 'Move blocks and connect pins with wires.',
      },
      ROCK: {
        name: 'Rock',
      },
      UNROCK: {
        name: 'Eraser',
        desc: 'Removes a block or rock from a tile (drag across several tiles).',
      },
      KNIFE: {
        name: 'Knife',
        desc: 'Drag a line across wires to cut them.',
      },
    },
  },
  toolbox: {
    tab: {
      world: 'Surface',
      logic: 'Underground',
    },
    transport: 'Transport',
    sensors: 'Sensors',
    io: 'Inputs and outputs',
    gates: 'Gates',
    moreGates: 'Compound gates',
    build: 'Building',
    moving: 'Moving containers',
    numbers: 'Changing numbers',
  },
  machines: {
    PISTON: {
      name: 'Piston',
    },
    ARM: {
      name: 'Arm',
    },
    CONVEYOR: {
      name: 'Conveyor',
    },
    DISPENSER: {
      name: 'Dock',
    },
    STORAGE: {
      name: 'Storage',
    },
    SCANNER: {
      name: 'Scanner',
    },
    STAMPER: {
      name: 'Stamper',
    },
    ADDER: {
      name: 'Adder',
    },
    RADAR: {
      name: 'Radar',
    },
  },
  crate: {
    valueLabel: 'Number on the container',
    present: 'here',
  },
  inspector: {
    anyValue: 'Any number',
    newCrate: 'New container',
    pick: 'Containers the dock draws from',
    order: 'Storage order',
    title: 'Part settings',
    timerOn: 'On for (steps)',
    timerOff: 'Off for (steps)',
    less: 'Less',
    more: 'More',
    typeValue: 'Tap to type a number.',
    delay: 'Delay (steps)',
    buttonHold: 'Press length (steps)',
    inputs: 'Number of inputs',
    swap: 'Swap for',
  },
  world: {
    label: 'Colony world',
    roleDescription: 'building grid',
    crate: 'container',
    empty: 'empty tile',
    radarCount: 'containers detected: {{count}}',
    hintTitle: 'Build something that works!',
    hint: 'Pick a machine in the toolbox and click a tile, or drag it onto the world. The R key rotates the selected machine. Then connect the machines underground (⛏) and press Start.',
    tools: {
      select: {
        name: 'Select',
        desc: 'Click a machine or a container to select it and move it.',
      },
      CRATE: {
        name: 'Container',
      },
      WALL: {
        name: 'Wall',
      },
      ERASE: {
        name: 'Eraser',
        desc: 'Removes a container, a machine or a wall from a tile.',
      },
    },
  },
  run: {
    label: 'World controls',
    play: 'Start',
    pause: 'Pause',
    step: 'Step',
    reset: 'Restart',
    speed: 'Speed',
    delivered: 'Delivered to storage',
  },
  components: {
    SWITCH: {
      name: 'Switch',
    },
    PUSH: {
      name: 'Button',
    },
    LAMP: {
      name: 'Lamp',
    },
    TIMER: {
      name: 'Clock',
    },
    DELAY: {
      name: 'Delay',
    },
    AND: {
      name: 'AND gate',
    },
    OR: {
      name: 'OR gate',
    },
    NOT: {
      name: 'NOT gate',
    },
    NAND: {
      name: 'NAND gate',
    },
    NOR: {
      name: 'NOR gate',
    },
    XOR: {
      name: 'XOR gate',
    },
    XNOR: {
      name: 'XNOR gate',
    },
  },
  gate: {
    AND: 'AND',
    OR: 'OR',
    NOT: 'NOT',
    NAND: 'NAND',
    NOR: 'NOR',
    XOR: 'XOR',
    XNOR: 'XNOR',
  },
  campaign: {
    title: 'Campaign',
    restart: 'Start over',
    goal: 'Task',
    next: 'Next level',
    noParts: 'In this level the machines are already in place. Go underground and connect them with logic.',
    left: 'left: {{count}}',
  },
  check: {
    done: 'Task complete!',
    logic: 'Wrong for: {{row}}.',
    storage: 'Container {{value}} went to the wrong storage.',
    refused: 'The storage refused container {{value}}.',
    progress: 'Delivered: {{done}} of {{need}}',
    top: 'top container',
    bottom: 'bottom container',
  },
  levels: {
    'bramka-i': {
      title: 'AND gate',
      goal: 'The belt runs only when both switches are on.',
    },
    'bramka-nie': {
      title: 'NOT gate',
      goal: 'The belt runs as long as the STOP switch is off.',
    },
    'start-stop': {
      title: 'Start and stop',
      goal: 'The belt runs when START is on and STOP is off.',
    },
    'zbuduj-lub': {
      title: 'Build OR',
      goal: 'Switch A or switch B can start the belt – one is enough.',
    },
    'dwa-przyciski': {
      title: 'Two buttons',
      goal: 'The dock releases a container when button A or B is pressed.',
    },
    skaner: {
      title: 'Scanner',
      goal: 'Put the ones aside and let the rest go to storage.',
    },
    trojki: {
      title: 'Threes',
      goal: 'Put the threes aside.',
    },
    stempel: {
      title: 'Stamper',
      goal: 'Every container must reach storage as a five.',
    },
    'zbuduj-albo': {
      title: 'Build XOR',
      goal: 'Ones and twos go aside, zeros and threes go straight on.',
    },
    wybor: {
      title: 'Choice',
      goal: 'Switch A chooses what goes aside: off – ones, on – twos.',
    },
    'plus-jeden': {
      title: 'Plus one',
      goal: 'Every container must leave one greater.',
    },
    'zbuduj-sumator': {
      title: 'Build an adder',
      goal: 'Stamp the sum of both containers on the top one.',
    },
    sumator: {
      title: 'Adder',
      goal: 'Turn each pair of containers into one carrying their sum.',
    },
    'plus-minus': {
      title: 'Plus and minus',
      goal: 'Subtract odd numbers from the bottom dock, add even ones.',
    },
    'zbuduj-nie-lub': {
      title: 'Build NOR',
      goal: 'Put the zeros aside.',
    },
    'zbuduj-nie-i': {
      title: 'Build NAND',
      goal: 'The belt stops only when both STOP switches are on.',
    },
    'zbuduj-nie-albo': {
      title: 'Build XNOR',
      goal: 'Zeros and threes go aside.',
    },
    zegar: {
      title: 'Clock',
      goal: 'The dock must release containers by itself, one after another.',
    },
    radar: {
      title: 'Radar',
      goal: 'The last belt starts only when the radar sees at least 4 containers.',
    },
    pomiar: {
      title: 'Measurement',
      goal: 'On each container leaving the belt, stamp how many containers are left behind it.',
    },
    opozniacz: {
      title: 'Delay',
      goal: 'The scanner is two tiles before the piston: push twos aside when they reach the piston.',
    },
    final: {
      title: 'Finale',
      goal: 'Add up pairs of containers; put sums greater than 7 aside.',
    },
  },
};
