import Phaser from 'phaser';
import { FUENTE, INCLINACION } from './config';

// Zona táctil del botón de martillazo (coordenadas del juego)
export const BOTON = { x: 312, y: 906, r: 50 };

// Botón para recalibrar en plena partida; solo existe al jugar inclinando
export const CENTRAR = { x: 270, y: 28, mw: 62, mh: 28 };

type EstadoSensor = 'listo' | 'denegado' | 'sin-sensor';
// iPhone (iOS 13 o posterior) añade este método, que solo funciona dentro de un toque
type ConPermiso = { requestPermission?: () => Promise<'granted' | 'denied'> };

const CLAVE_CONTROL = 'forge9.control';
const rad = Phaser.Math.DegToRad;

/** Sensor de inclinación. Es único: el permiso y la calibración sirven para todas las escenas. */
class Inclinacion {
  private preferida = false;            // lo que ha escogido el jugador
  private lectura: number | null = null; // grados hacia la derecha; null si aún no hay datos
  private centro = 0;
  private escuchando = false;

  constructor() {
    try { this.preferida = localStorage.getItem(CLAVE_CONTROL) === 'inclinar'; } catch { /* sin almacenamiento */ }
  }

  // Los navegadores solo dan el sensor en páginas https
  get disponible() {
    return window.isSecureContext && 'DeviceOrientationEvent' in window && window.matchMedia('(pointer: coarse)').matches;
  }

  get elegida() { return this.preferida && this.disponible; }

  get activa() { return this.elegida && this.lectura !== null; }

  elegir(si: boolean) {
    this.preferida = si;
    try { localStorage.setItem(CLAVE_CONTROL, si ? 'inclinar' : 'dedo'); } catch { /* sin almacenamiento */ }
  }

  /** Llamar siempre al levantar el dedo: iPhone no acepta la petición en otro momento */
  async pedir(): Promise<EstadoSensor> {
    if (this.lectura !== null) return 'listo';
    const pedirPermiso = (DeviceOrientationEvent as unknown as ConPermiso).requestPermission;
    if (pedirPermiso) {
      try {
        if (await pedirPermiso.call(DeviceOrientationEvent) !== 'granted') return 'denegado';
      } catch { return 'denegado'; }
    }
    if (!this.escuchando) { this.escuchando = true; window.addEventListener('deviceorientation', this.leer); }
    // Si no llega ningún dato es que no hay sensor o el navegador lo tiene bloqueado
    for (let i = 0; i < 15 && this.lectura === null; i++) await new Promise(r => setTimeout(r, 100));
    return this.lectura === null ? 'sin-sensor' : 'listo';
  }

  // Usa la dirección de la gravedad y no "gamma" a secas, que salta con el móvil casi vertical
  private leer = (e: DeviceOrientationEvent) => {
    if (e.beta === null || e.gamma === null) return;
    const gx = Math.cos(rad(e.beta)) * Math.sin(rad(e.gamma)), gy = -Math.sin(rad(e.beta));
    const giro = rad(screen.orientation?.angle ?? 0); // por si la pantalla está girada
    const lado = gx * Math.cos(giro) - gy * Math.sin(giro);
    this.lectura = Phaser.Math.RadToDeg(Math.asin(Phaser.Math.Clamp(lado, -1, 1)));
  };

  /** La postura actual pasa a ser el centro */
  calibrar() {
    this.centro = Phaser.Math.Clamp(this.lectura ?? 0, -INCLINACION.centroMax, INCLINACION.centroMax);
  }

  get eje(): number {
    const g = (this.lectura ?? 0) - this.centro;
    const { zonaMuerta, max } = INCLINACION;
    return Math.sign(g) * Phaser.Math.Clamp((Math.abs(g) - zonaMuerta) / (max - zonaMuerta), 0, 1);
  }
}
export const inclinacion = new Inclinacion();

/** Botones DEDO / INCLINAR, para el título y el final de la partida */
export class SelectorControl {
  private botones: { inclinar: boolean; caja: Phaser.GameObjects.Rectangle; texto: Phaser.GameObjects.Text }[];
  private nota: Phaser.GameObjects.Text;
  private ocupado = false;
  private pulsado = -1;

  constructor(private s: Phaser.Scene, private y: number, depth: number, private alCambiar: () => void = () => {}) {
    const texto = (x: number, ty: number, t: string, tam: number) =>
      s.add.text(x, ty, t, { fontFamily: FUENTE, fontSize: `${tam}px`, color: '#ffffff', align: 'center', lineSpacing: 5 }).setOrigin(0.5).setDepth(depth + 1);
    this.botones = [false, true].map(inclinar => {
      const x = inclinar ? 365 : 175;
      return { inclinar, caja: s.add.rectangle(x, y, 180, 54, 0x231f2a).setDepth(depth), texto: texto(x, y, inclinar ? 'INCLINAR' : 'DEDO', 14) };
    });
    this.nota = texto(270, y - 44, '', 12).setBackgroundColor('#231f2a').setPadding(8, 5, 8, 5).setVisible(false);
    // Solo cuentan los toques que empiezan aquí, no un dedo que ya estaba apoyado
    s.input.on('pointerdown', (p: Phaser.Input.Pointer) => { if (this.contiene(p)) this.pulsado = p.id; });
    // En pointerup, no en pointerdown, por el permiso de iPhone
    const soltar = (p: Phaser.Input.Pointer) => {
      if (this.pulsado !== p.id) return;
      this.pulsado = -1;
      const b = this.botones.find(q => Math.abs(p.downX - q.caja.x) < 95 && Math.abs(p.upX - q.caja.x) < 95);
      if (b) void this.elegir(b.inclinar);
    };
    s.input.on('pointerup', soltar);
    this.pintar();
  }

  contiene(p: Phaser.Input.Pointer) { return Math.abs(p.downY - this.y) < 36 && Math.abs(p.downX - 270) < 190; }

  /** Devuelve true si se puede jugar con el control elegido */
  async elegir(inclinar: boolean): Promise<boolean> {
    if (this.ocupado) return false;
    this.ocupado = true;
    const r = inclinar ? await inclinacion.pedir() : 'listo';
    this.ocupado = false;
    inclinacion.elegir(inclinar && r === 'listo');
    if (!this.s.scene.isActive()) return false; // la partida empezó mientras se esperaba al sensor
    this.nota.setVisible(r !== 'listo').setText(r === 'denegado' ? 'SIN PERMISO: USA EL DEDO' : 'SIN SENSOR: USA EL DEDO');
    this.pintar();
    this.alCambiar();
    return r === 'listo';
  }

  private pintar() {
    for (const b of this.botones) {
      const si = b.inclinar === inclinacion.elegida;
      b.caja.setStrokeStyle(3, si ? 0xff7a1a : 0x4a3a48).setFillStyle(si ? 0x5a2410 : 0x231f2a);
      b.texto.setColor(si ? '#ffffff' : '#a89cae');
    }
  }
}

/**
 * Único punto de entrada de los controles. El juego solo lee "eje" (-1 a 1),
 * "forjar" y "martillazo()". Al inclinar, el móvil mueve y cualquier dedo en pantalla forja.
 * ALT se evita a propósito: ALT + flecha es "página anterior" en el navegador.
 */
export class Controles {
  private t: Record<'izq' | 'der' | 'a' | 'd' | 'espacio' | 'ctrl' | 'g', Phaser.Input.Keyboard.Key> | null = null;
  private pedido = false;

  constructor(private s: Phaser.Scene) {
    s.input.addPointer(1); // un dedo mueve y otro pulsa el martillo
    s.input.on('pointerdown', (p: Phaser.Input.Pointer) => {
      if (this.enBoton(p)) this.pedido = true;
      else if (this.enCentrar(p)) this.calibrar();
    });
    this.calibrar();

    const k = s.input.keyboard;
    if (!k) return;
    // En Mac, CTRL + flechas cambia de escritorio: allí conviene usar espacio o G
    this.t = k.addKeys({ izq: 'LEFT', der: 'RIGHT', a: 'A', d: 'D', espacio: 'SPACE', ctrl: 'CTRL', g: 'G' }) as NonNullable<typeof this.t>;
    k.on('keydown', (e: KeyboardEvent) => {
      if (!e.repeat && (e.key === 'Shift' || e.code === 'KeyB' || e.code === 'KeyH')) this.pedido = true;
    });
    // Con CTRL pulsado, evita atajos del navegador como marcadores (CTRL+D) o imprimir (CTRL+P)
    const frenar = (e: KeyboardEvent) => {
      if (/^(Arrow|Key[ABDGHMP]$|Space)/.test(e.code)) e.preventDefault();
    };
    window.addEventListener('keydown', frenar);
    // Al perder el foco se sueltan las teclas para que no se queden pulsadas
    const soltar = () => k.resetKeys();
    s.game.events.on('blur', soltar);
    s.events.once('shutdown', () => {
      window.removeEventListener('keydown', frenar);
      s.game.events.off('blur', soltar);
    });
  }

  private enBoton(p: Phaser.Input.Pointer) {
    return Math.abs(p.downX - BOTON.x) < BOTON.r && Math.abs(p.downY - BOTON.y) < BOTON.r;
  }

  private enCentrar(p: Phaser.Input.Pointer) {
    return inclinacion.activa && Math.abs(p.downX - CENTRAR.x) < CENTRAR.mw && Math.abs(p.downY - CENTRAR.y) < CENTRAR.mh;
  }

  get inclinando() { return inclinacion.activa; }

  calibrar() { inclinacion.calibrar(); }

  // Primer dedo (o ratón) que no esté sobre un botón
  private dedo() {
    const i = this.s.input;
    return [i.mousePointer, i.pointer1, i.pointer2].find(p => p?.isDown && !this.enBoton(p) && !this.enCentrar(p));
  }

  eje(xJugador: number): number {
    const t = this.t;
    const teclado = t ? Number(t.der.isDown || t.d.isDown) - Number(t.izq.isDown || t.a.isDown) : 0;
    if (teclado) return teclado;
    if (inclinacion.activa) return inclinacion.eje;
    const p = this.dedo();
    return p ? Phaser.Math.Clamp((p.worldX - xJugador) / 45, -1, 1) : 0;
  }

  get forjar(): boolean {
    const t = this.t;
    return !!(t && (t.espacio.isDown || t.ctrl.isDown || t.g.isDown)) || !!this.dedo();
  }

  // Devuelve true una sola vez por pulsación
  martillazo(): boolean {
    const p = this.pedido;
    this.pedido = false;
    return p;
  }
}
