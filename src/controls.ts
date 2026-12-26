import Phaser from 'phaser';

// Zona táctil del botón de martillazo (coordenadas del juego)
export const BOTON = { x: 312, y: 906, r: 50 };

/**
 * Único punto de entrada de los controles. El juego solo lee "eje" (-1 a 1),
 * "forjar" y "martillazo()". En la fase móvil se añadirá aquí la inclinación.
 * ALT se evita a propósito: ALT + flecha es "página anterior" en el navegador.
 */
export class Controles {
  private t: Record<'izq' | 'der' | 'a' | 'd' | 'espacio' | 'ctrl' | 'g', Phaser.Input.Keyboard.Key> | null = null;
  private pedido = false;

  constructor(private s: Phaser.Scene) {
    s.input.addPointer(1); // un dedo mueve y otro pulsa el martillo
    s.input.on('pointerdown', (p: Phaser.Input.Pointer) => { if (this.enBoton(p)) this.pedido = true; });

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

  // Primer dedo (o ratón) que no esté sobre el botón
  private dedo() {
    const i = this.s.input;
    return [i.mousePointer, i.pointer1, i.pointer2].find(p => p?.isDown && !this.enBoton(p));
  }

  eje(xJugador: number): number {
    const t = this.t;
    const teclado = t ? Number(t.der.isDown || t.d.isDown) - Number(t.izq.isDown || t.a.isDown) : 0;
    if (teclado) return teclado;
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
