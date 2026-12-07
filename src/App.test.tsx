// @vitest-environment jsdom
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import App from './App';
import { inputValue } from './engine';
import i18n, { i18nReady } from './i18n';
import { useApp } from './store/appStore';
import { loadSaved, startAutosave } from './store/persist';
import { useSandbox } from './store/sandboxStore';

beforeAll(async () => {
  await i18nReady;
  // Testy sprawdzają angielskie napisy niezależnie od języka przeglądarki.
  await i18n.changeLanguage('en');
  useApp.setState({ language: 'en' });
});

const initialSandbox = useSandbox.getState();
const s = () => useSandbox.getState();

afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.restoreAllMocks();
  // Pełny reset sandboxa (także historii), żeby testy nie wpływały na siebie.
  useSandbox.setState(initialSandbox, true);
  useApp.setState({ screen: 'menu', settingsOpen: false, language: 'en' });
});

/** Stawia maszynę albo pojemnik bieżącym narzędziem, tak jak kliknięcie pola w świecie. */
const place = (tool: Parameters<ReturnType<typeof useSandbox.getState>['setWorldTool']>[0], x: number, y: number) => {
  s().setWorldTool(tool);
  s().applyTool({ x, y });
};

describe('menu główne', () => {
  it('prowadzi do sandboxa', () => {
    render(<App />);
    fireEvent.click(screen.getByRole('button', { name: /Sandbox/ }));
    expect(useApp.getState().screen).toBe('sandbox');
  });

  it('ustawienia przełączają język na polski i z powrotem', async () => {
    render(<App />);
    act(() => useApp.getState().openSettings());
    fireEvent.click(screen.getByRole('radio', { name: 'Polski' }));
    expect(await screen.findByRole('heading', { name: 'Ustawienia' })).toBeTruthy();
    expect(document.documentElement.lang).toBe('pl');
    fireEvent.click(screen.getByRole('radio', { name: 'English' }));
    expect(await screen.findByRole('heading', { name: 'Settings' })).toBeTruthy();
  });
});

describe('sandbox', () => {
  it('dodaje przełącznik z przybornika i pozwala go włączyć klawiaturą', async () => {
    useApp.setState({ screen: 'sandbox' });
    render(<App />);

    fireEvent.click(screen.getByRole('button', { name: 'Underground' }));
    fireEvent.click(screen.getAllByRole('button', { name: /Switch/ })[0]);
    expect(s().circuit.components).toHaveLength(1);

    const sw = screen.getByRole('button', { name: /Switch A: off$/ });
    fireEvent.keyDown(sw, { key: 'Enter' });
    expect(await screen.findByRole('button', { name: /Switch A: on$/ })).toBeTruthy();
  });

  it('zapala lampkę połączoną z włączonym przełącznikiem', () => {
    useApp.setState({ screen: 'sandbox' });
    render(<App />);
    const sw = s().addComponent('SWITCH', 40, 40);
    const lamp = s().addComponent('LAMP', 240, 40);
    expect(s().connect({ componentId: sw, pin: 0 }, { componentId: lamp, pin: 0 })).toBe(true);
    s().toggleSwitch(sw);
    expect(s().sim.values[lamp]).toBe(true);
  });

  it('klawisz Q zmienia piętro, ale nie przy otwartym oknie ustawień', () => {
    useApp.setState({ screen: 'sandbox' });
    render(<App />);
    fireEvent.click(screen.getByRole('button', { name: 'Settings' }));
    fireEvent.keyDown(window, { key: 'q' });
    expect(s().layer).toBe('surface');
    act(() => useApp.getState().closeSettings());
    fireEvent.keyDown(window, { key: 'q' });
    expect(s().layer).toBe('underground');
  });

  it('zamknięty przybornik jest wyłączony z fokusu (inert)', () => {
    useApp.setState({ screen: 'sandbox' });
    const { container } = render(<App />);
    const box = container.querySelector('.toolbox')!;
    expect(box.hasAttribute('inert')).toBe(false);
    fireEvent.click(screen.getByRole('button', { name: 'Toolbox' }));
    expect(box.classList.contains('closed')).toBe(true);
    expect(box.hasAttribute('inert')).toBe(true);
  });

  it('część wzięta z przybornika zostaje w ręce; drugie kliknięcie ją odkłada', () => {
    useApp.setState({ screen: 'sandbox' });
    const { container } = render(<App />);
    const part = () => container.querySelector<HTMLButtonElement>('.toolbox [data-part="CONVEYOR"]')!;
    fireEvent.click(part());
    expect(s().worldTool).toBe('CONVEYOR');
    act(() => {
      s().applyTool({ x: 1, y: 1 });
      s().applyTool({ x: 3, y: 1 });
    });
    expect(s().world.machines.filter((m) => m.kind === 'CONVEYOR')).toHaveLength(2);
    expect(s().worldTool).toBe('CONVEYOR');
    fireEvent.click(part());
    expect(s().worldTool).toBe('select');
  });

  it('autozapis zachowuje projekt w przeglądarce', () => {
    vi.useFakeTimers();
    localStorage.clear();
    const stop = startAutosave();
    try {
      s().addComponent('SWITCH', 40, 40);
      place('PISTON', 2, 2);
      vi.advanceTimersByTime(600);
      const saved = loadSaved();
      expect(saved?.project.circuit.components).toHaveLength(2);
      expect(saved?.project.world.machines).toHaveLength(1);
    } finally {
      stop();
      localStorage.clear();
    }
  });
});

describe('świat maszyn', () => {
  it('postawiona maszyna dostaje klocek na planszy logiki', async () => {
    useApp.setState({ screen: 'sandbox' });
    render(<App />);
    act(() => place('PISTON', 2, 2));
    // Klocek maszyny leży w podziemiu: test przełącza warstwę tak jak użytkownik (przycisk albo klawisz Q).
    fireEvent.click(screen.getByRole('button', { name: 'Underground' }));
    expect(await screen.findByRole('button', { name: 'Piston 1: off' })).toBeTruthy();
    // Narzędzie wraca do zaznaczania, a nowa maszyna jest zaznaczona.
    expect(s().worldTool).toBe('select');
    expect(s().selection?.type).toBe('machine');
  });

  it('przełącznik przez przewód wysuwa tłok po kroku świata', () => {
    place('PISTON', 3, 3);
    const sw = s().addComponent('SWITCH', 200, 200);
    const port = s().circuit.components.find((c) => c.kind === 'ACTUATOR')!;
    const pistonId = port.machineId!;
    expect(s().connect({ componentId: sw, pin: 0 }, { componentId: port.id, pin: 0 })).toBe(true);

    s().toggleSwitch(sw);
    expect(s().run.active[pistonId]).toBeFalsy();
    s().stepOnce();
    expect(s().run.active[pistonId]).toBe(true);
  });

  it('cofnięcie usuwa maszynę razem z jej klockiem', () => {
    place('SCANNER', 1, 1);
    expect(s().circuit.components).toHaveLength(1);
    s().undo();
    expect(s().world.machines).toHaveLength(0);
    expect(s().circuit.components).toHaveLength(0);
  });

  it('klocka maszyny nie da się usunąć z planszy osobno', () => {
    place('PISTON', 0, 0);
    const port = s().circuit.components[0];
    s().select({ type: 'component', id: port.id });
    s().removeSelected();
    expect(s().circuit.components).toHaveLength(1);
  });

  it('edycja świata zatrzymuje przebieg i wraca do startu', () => {
    place('DISPENSER', 0, 0);
    s().play();
    s().tick();
    expect(s().run.tick).toBe(1);
    place('WALL', 5, 5);
    expect(s().running).toBe(false);
    expect(s().run.tick).toBe(0);
  });

  it('kolejne ruchy strzałkami dają jeden wpis historii', () => {
    place('PISTON', 0, 0);
    const before = s().past.length;
    s().nudgeWorldItem(1, 0);
    s().nudgeWorldItem(1, 0);
    s().nudgeWorldItem(0, 1);
    expect(s().past.length).toBe(before + 1);
    expect(s().world.machines[0]).toMatchObject({ x: 2, y: 1 });
  });

  it('dok i skaner mają znaczek trybu, który obraca się z maszyną, ale stoi prosto', () => {
    useApp.setState({ screen: 'sandbox' });
    const { container } = render(<App />);
    act(() => {
      place('DISPENSER', 1, 1);
      place('SCANNER', 3, 1);
      s().setWorldTool('select');
    });
    const world = () => container.querySelector('.world-wrap svg.world')!;
    // Dok losujący z kilku liczb: dwa pojemniki; skaner: pole ze znakiem zapytania.
    expect(world().querySelectorAll('.mode-badge .crate-art')).toHaveLength(2);
    expect(world().querySelectorAll('.mode-badge .badge-read')).toHaveLength(1);
    // Dok z jedną wybraną liczbą: plakietka pokazuje pojemnik, który wyda.
    const dock = s().world.machines[0].id;
    act(() => s().setMachineConfig(dock, { pick: [12] }));
    expect(world().querySelectorAll('.mode-badge .crate-art.c12')).toHaveLength(1);
    expect(world().querySelectorAll('.mode-badge .crate-art')).toHaveLength(1);
    // Znaczek leży na obracanej maszynie i odkręca się o jej kąt.
    act(() => {
      s().select({ type: 'machine', id: dock });
      s().rotateSelected();
    });
    const turn = world().querySelector<SVGGElement>('g.machine[data-machine="DISPENSER"] .machine-turn')!;
    const mark = turn.querySelector<SVGGElement>('.mode-upright')!;
    expect(turn.style.transform).toBe('rotate(90deg)');
    expect(mark.style.transform).toContain('rotate(-90deg)');
  });

  it('panel doku: bez wyboru wszystkie liczby, kliknięcie wybiera jedną, "każda" wraca do wszystkich', () => {
    useApp.setState({ screen: 'sandbox' });
    render(<App />);
    act(() => {
      place('DISPENSER', 1, 1);
      s().setWorldTool('select');
    });
    const dock = s().world.machines[0].id;
    act(() => s().select({ type: 'machine', id: dock }));
    fireEvent.click(screen.getByRole('button', { name: 'container: 5' }));
    expect(s().world.machines[0].config?.pick).toEqual([5]);
    fireEvent.click(screen.getByRole('button', { name: 'container: 9' }));
    expect(s().world.machines[0].config?.pick).toEqual([5, 9]);
    fireEvent.click(screen.getByRole('button', { name: 'Any number' }));
    expect(s().world.machines[0].config?.pick).toBeUndefined();
  });

  it('numerki maszyn widać tylko wtedy, gdy są potrzebne', () => {
    vi.useFakeTimers();
    useApp.setState({ screen: 'sandbox' });
    const { container } = render(<App />);
    act(() => {
      place('PISTON', 3, 3);
      s().setWorldTool('select');
      s().select(null);
    });
    const badge = () => container.querySelector('.world-wrap .machine-badge')!;
    // Zaraz po postawieniu widać numer, po chwili gaśnie.
    expect(badge().classList.contains('shown')).toBe(true);
    act(() => void vi.advanceTimersByTime(3500));
    expect(badge().classList.contains('shown')).toBe(false);
    act(() => s().select({ type: 'machine', id: s().world.machines[0].id }));
    expect(badge().classList.contains('shown')).toBe(true);
    act(() => s().select(null));
    expect(badge().classList.contains('shown')).toBe(false);
  });

  it('dymek czynności chowa się w czasie przeciągania', async () => {
    useApp.setState({ screen: 'sandbox' });
    render(<App />);
    act(() => {
      place('PISTON', 3, 3);
      s().setWorldTool('select');
    });
    const name = 'Actions for the selected item';
    // jsdom nie ma układu: dymek liczy położenie z prostokąta zaznaczenia, więc test go podstawia.
    vi.spyOn(Element.prototype, 'getBoundingClientRect').mockReturnValue(new DOMRect(100, 100, 50, 50));
    act(() => s().select({ type: 'machine', id: s().world.machines[0].id }));
    expect(await screen.findByRole('toolbar', { name })).toBeTruthy();
    act(() => s().beginDrag());
    expect(screen.queryByRole('toolbar', { name })).toBeNull();
    act(() => s().endDrag());
    expect(await screen.findByRole('toolbar', { name })).toBeTruthy();
  });
});

describe('podziemie i grupy', () => {
  it('przewód przez skałę jest odrzucany z komunikatem', async () => {
    useApp.setState({ screen: 'sandbox' });
    render(<App />);
    // Pełna kolumna skały (kolumna 5 podziemia) dzieli planszę na dwie części.
    act(() => {
      for (let y = 0; y < 18; y++) s().paintRock({ x: 510, y: y * 100 + 10 }, true);
    });
    const sw = s().addComponent('SWITCH', 0, 0);
    const lamp = s().addComponent('LAMP', 900, 0);
    const near = s().addComponent('LAMP', 200, 200);
    let ok = true;
    act(() => {
      ok = s().connect({ componentId: sw, pin: 0 }, { componentId: lamp, pin: 0 });
    });
    expect(ok).toBe(false);
    // Zdanie jest tylko dla czytnika ekranu; użytkownik widzi znak na polu pinu lampki.
    expect(await screen.findByText(/cannot go through rock/, { selector: '[role=status] span' })).toBeTruthy();
    expect(s().notice?.where).toEqual({ layer: 'underground', x: 900, y: 0 });
    expect(s().connect({ componentId: sw, pin: 0 }, { componentId: near, pin: 0 })).toBe(true);
  });

  it('w podziemiu widać obwódki ścian i maszyn', () => {
    place('PISTON', 3, 3);
    place('WALL', 6, 2);
    s().setWorldTool('select');
    useApp.setState({ screen: 'sandbox' });
    const { container } = render(<App />);
    expect(container.querySelectorAll('.board-wrap .world-outline.machine')).toHaveLength(1);
    expect(container.querySelectorAll('.board-wrap .world-outline.wall')).toHaveLength(1);
  });

  it('grupa: kopiuj i wklej, usunięcie, przesunięcie', () => {
    const a = s().addComponent('SWITCH', 0, 0);
    const b = s().addComponent('SWITCH', 0, 100);
    const xor = s().addComponent('XOR', 200, 0);
    const and = s().addComponent('AND', 200, 100);
    const sum = s().addComponent('LAMP', 500, 0);
    const carry = s().addComponent('LAMP', 500, 100);
    const con = (x: string, y: string, p = 0) => s().connect({ componentId: x, pin: 0 }, { componentId: y, pin: p });
    con(a, xor, 0);
    con(b, xor, 1);
    con(a, and, 0);
    con(b, and, 1);
    con(xor, sum);
    con(and, carry);

    s().setMulti([xor, and]);
    s().copySelection();
    s().paste();
    expect(s().multi).toHaveLength(2);
    expect(s().circuit.components).toHaveLength(8);
    s().removeSelected();
    expect(s().circuit.components).toHaveLength(6);

    s().setMulti([xor, and]);
    expect(s().moveGroup(1, 0)).toBe(true);
    expect(s().circuit.components.find((c) => c.id === xor)!.x).toBe(300);
    // Półsumator działa dalej po przesunięciu.
    s().toggleSwitch(a);
    s().toggleSwitch(b);
    expect(s().sim.values[sum]).toBe(false);
    expect(s().sim.values[carry]).toBe(true);
  });

  it('wejście bramki świeci tylko wtedy, gdy dochodzi do niego 1 przewodem', () => {
    const not = s().addComponent('NOT', 200, 0);
    // NOT bez przewodu daje 1 na wyjściu, ale jej wejście ma 0.
    expect(s().sim.values[not]).toBe(true);
    expect(inputValue(s().circuit, s().sim.values, { componentId: not, pin: 0 })).toBe(false);
    const sw = s().addComponent('SWITCH', 0, 0);
    s().connect({ componentId: sw, pin: 0 }, { componentId: not, pin: 0 });
    s().toggleSwitch(sw);
    expect(inputValue(s().circuit, s().sim.values, { componentId: not, pin: 0 })).toBe(true);
  });

  it('przeciągnięcie na niedozwolone pole pokazuje znak z miejscem', () => {
    const a = s().addComponent('NOT', 0, 0);
    s().addComponent('NOT', 100, 0);
    s().explainMove(a, 150, 50);
    expect(s().notice).toMatchObject({ key: 'occupied', where: { layer: 'underground', x: 100, y: 0 } });
    // Maszyna nad elektroniką: znak „pod spodem jest logika”.
    s().addComponent('NOT', 400, 400);
    place('PISTON', 5, 5);
    s().setWorldTool('select');
    s().select({ type: 'machine', id: s().world.machines[0].id });
    expect(s().explainWorldMove({ x: 2, y: 2 })).toBe('logicBelow');
    expect(s().notice).toMatchObject({ key: 'logicBelow', where: { layer: 'surface', x: 2, y: 2 } });
  });

  it('podłączona maszyna nie przejdzie za skałę', () => {
    // Ściana skały w kolumnie 6 podziemia (między polami świata 2 i 3).
    for (let y = 0; y < s().world.height * 2; y++) s().paintRock({ x: 650, y: y * 100 + 50 }, true);
    place('PISTON', 1, 1);
    s().setWorldTool('select');
    const port = s().circuit.components.find((c) => c.machineId === s().world.machines[0].id)!;
    const sw = s().addComponent('SWITCH', 50, 50);
    s().connect({ componentId: sw, pin: 0 }, { componentId: port.id, pin: 0 });
    s().select({ type: 'machine', id: s().world.machines[0].id });
    expect(s().explainWorldMove({ x: 4, y: 1 })).toBe('wireCut');
    expect(s().notice?.key).toBe('wireCut');
    // Maszyna została na miejscu.
    expect(s().world.machines[0]).toMatchObject({ x: 1, y: 1 });
  });

  it('gumka w podziemiu zdejmuje klocek i skałę, ale nie port maszyny', () => {
    place('PISTON', 3, 3);
    const port = s().circuit.components.find((c) => c.machineId)!;
    const not = s().addComponent('NOT', 0, 0);
    s().paintRock({ x: 1010, y: 10 }, true);
    s().eraseLogic({ x: 10, y: 10 });
    s().eraseLogic({ x: port.x + 10, y: port.y + 10 });
    s().eraseLogic({ x: 1010, y: 10 });
    const ids = s().circuit.components.map((c) => c.id);
    expect(ids).not.toContain(not);
    expect(ids).toContain(port.id);
    expect(s().world.rock).toEqual([]);
  });

  it('ostatnio używane: najwyżej 4 części, najnowsza pierwsza, bez powtórzeń', () => {
    for (const kind of ['AND', 'OR', 'NOT', 'XOR', 'AND', 'LAMP'] as const) s().setPlacing({ kind });
    expect(s().recent.underground.map((r) => r.kind)).toEqual(['LAMP', 'AND', 'XOR', 'NOT']);
    s().takeWorldPart('PISTON');
    s().takeWorldPart('CONVEYOR');
    s().takeWorldPart('PISTON', true);
    expect(s().recent.surface).toEqual(['PISTON', 'CONVEYOR']);
    expect(s().keepPlacing).toBe(true);
    s().setWorldTool('select');
    expect(s().keepPlacing).toBe(false);
  });

  it('opóźniacz w sandboxie: lampka zapala się po N krokach', () => {
    const sw = s().addComponent('SWITCH', 0, 0);
    const d = s().addComponent('DELAY', 200, 0);
    const lamp = s().addComponent('LAMP', 400, 0);
    s().setDelay(d, 2);
    s().connect({ componentId: sw, pin: 0 }, { componentId: d, pin: 0 });
    s().connect({ componentId: d, pin: 0 }, { componentId: lamp, pin: 0 });
    s().toggleSwitch(sw);
    expect(s().sim.values[lamp]).toBe(false);
    s().stepOnce();
    expect(s().sim.values[lamp]).toBe(false);
    s().stepOnce();
    expect(s().sim.values[lamp]).toBe(true);
    // Od nowa: kolejka opóźniacza wraca do zera.
    s().resetSimulation();
    expect(s().sim.values[lamp]).toBe(false);
  });
});
