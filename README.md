# Ajedrez por Pinza

Aplicacion web de ajedrez controlada con la mano usando vision por computadora.
Apuntas con el dedo indice, cierras la pinza (indice + pulgar) para agarrar una pieza y sueltas para moverla.

![Vista previa](src/assets/hero.png)

## Tecnologias

- React + TypeScript + Vite
- `chess.js` para las reglas del juego
- `@mediapipe/tasks-vision` para deteccion de mano en tiempo real

## Caracteristicas

- Tablero interactivo con movimientos legales de ajedrez
- Control por gestos de mano (pinza abierta/cerrada)
- Camara integrada con indicador visual del dedo
- Feedback visual de seleccion, objetivo y movimiento invalido
- Reinicio rapido de partida

## Requisitos

- Node.js 20 o superior
- Navegador moderno con soporte de `getUserMedia`
- Webcam habilitada
- Permiso de camara en el navegador

Nota: la camara funciona en `localhost` (entorno local seguro) o en sitios con HTTPS.

## Instalacion

```bash
npm install
```

## Uso

### Desarrollo

```bash
npm run dev
```

### Build de produccion

```bash
npm run build
```

### Vista previa del build

```bash
npm run preview
```

### Linter

```bash
npm run lint
```

## Como jugar

1. Coloca la mano frente a la camara.
2. Mueve el indice para apuntar a una pieza de tu turno.
3. Cierra la pinza para agarrarla.
4. Mueve la mano a la casilla destino.
5. Abre la pinza para soltar la pieza.

## Estructura principal

- `src/App.tsx`: logica de ajedrez, control por gestos y UI principal
- `src/index.css`: estilos globales
- `public/`: assets publicos

## Troubleshooting rapido

- Si no aparece la camara, verifica permisos del navegador y recarga.
- Si el detector se reinicia, espera unos segundos para que se recupere.
- Si la mano no se detecta bien, mejora iluminacion y fondo.
