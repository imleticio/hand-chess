import { useEffect, useMemo, useRef, useState } from 'react'
import { Chess } from 'chess.js'
import type { Square } from 'chess.js'
import { FilesetResolver, HandLandmarker } from '@mediapipe/tasks-vision'

type Cursor = {
  x: number
  y: number
  visible: boolean
}

type Finger = {
  x: number
  y: number
  visible: boolean
}

type BoardPointer = {
  x: number
  y: number
  visible: boolean
}

const FILES = ['a', 'b', 'c', 'd', 'e', 'f', 'g', 'h'] as const

const PIECES: Record<string, string> = {
  wp: '♙',
  wr: '♖',
  wn: '♘',
  wb: '♗',
  wq: '♕',
  wk: '♔',
  bp: '♟',
  br: '♜',
  bn: '♞',
  bb: '♝',
  bq: '♛',
  bk: '♚',
}

const PINCH_CLOSE = 0.05
const PINCH_OPEN = 0.075
const VISION_VERSION = '0.10.34'
const VISION_WASM_URL = `https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@${VISION_VERSION}/wasm`

function squareFromPoint(x: number, y: number, board: DOMRect | null): Square | null {
  if (!board) return null
  if (x < board.left || x > board.right || y < board.top || y > board.bottom) return null

  const cell = Math.min(board.width, board.height) / 8
  const file = Math.min(7, Math.max(0, Math.floor((x - board.left) / cell)))
  const rank = Math.min(7, Math.max(0, Math.floor((y - board.top) / cell)))
  return `${FILES[file]}${8 - rank}` as Square
}

function App() {
  const chessRef = useRef(new Chess())
  const boardRef = useRef<HTMLDivElement | null>(null)
  const videoRef = useRef<HTMLVideoElement | null>(null)
  const rafRef = useRef<number | null>(null)
  const retryTimerRef = useRef<number | null>(null)
  const streamRef = useRef<MediaStream | null>(null)
  const handRef = useRef<HandLandmarker | null>(null)
  const invalidTimerRef = useRef<number | null>(null)

  const [fen, setFen] = useState(chessRef.current.fen())
  const [selectedSquare, setSelectedSquare] = useState<Square | null>(null)
  const [grabbedSquare, setGrabbedSquare] = useState<Square | null>(null)
  const [hoverSquare, setHoverSquare] = useState<Square | null>(null)
  const [cursor, setCursor] = useState<Cursor>({ x: 0, y: 0, visible: false })
  const [finger, setFinger] = useState<Finger>({ x: 0, y: 0, visible: false })
  const [boardPointer, setBoardPointer] = useState<BoardPointer>({ x: 0, y: 0, visible: false })
  const [pinchClosed, setPinchClosed] = useState(false)
  const [cameraReady, setCameraReady] = useState(false)
  const [cameraError, setCameraError] = useState<string | null>(null)
  const [invalidSquare, setInvalidSquare] = useState<Square | null>(null)
  const [invalidMoveHint, setInvalidMoveHint] = useState('')

  const board = useMemo(() => chessRef.current.board(), [fen])
  const turn = chessRef.current.turn()

  const legalTargets = useMemo(() => {
    if (!selectedSquare) return new Set<string>()
    const moves = chessRef.current.moves({ square: selectedSquare, verbose: true })
    return new Set<string>(moves.map((move) => move.to))
  }, [fen, selectedSquare])

  const status = useMemo(() => {
    const chess = chessRef.current
    if (chess.isCheckmate()) return `Jaque mate — Ganan ${chess.turn() === 'w' ? 'Negras' : 'Blancas'}`
    if (chess.isStalemate()) return 'Tablas por ahogado'
    if (chess.isDraw()) return 'Tablas'
    if (chess.isCheck()) return `¡Jaque a ${turn === 'w' ? 'Blancas' : 'Negras'}!`
    return null
  }, [fen, turn])

  const grabbedPieceSymbol = useMemo(() => {
    if (!grabbedSquare) return ''
    const piece = chessRef.current.get(grabbedSquare)
    if (!piece) return ''
    return PIECES[`${piece.color}${piece.type}`]
  }, [grabbedSquare, fen])

  const refreshGame = () => {
    setFen(chessRef.current.fen())
  }

  const markInvalidMove = (to: Square) => {
    setInvalidSquare(to)
    setInvalidMoveHint('Movimiento inválido')
    if (invalidTimerRef.current) window.clearTimeout(invalidTimerRef.current)
    invalidTimerRef.current = window.setTimeout(() => {
      setInvalidSquare(null)
      setInvalidMoveHint('')
      invalidTimerRef.current = null
    }, 900)
  }

  const tryMove = (from: Square, to: Square) => {
    let result: ReturnType<Chess['move']> | null = null
    try {
      result = chessRef.current.move({ from, to, promotion: 'q' })
    } catch {
      return false
    }
    if (!result) return false
    setInvalidSquare(null)
    setInvalidMoveHint('')
    setSelectedSquare(null)
    setGrabbedSquare(null)
    refreshGame()
    return true
  }

  const handleSquarePress = (square: Square) => {
    const chess = chessRef.current
    const piece = chess.get(square)

    if (!selectedSquare) {
      if (piece && piece.color === chess.turn()) setSelectedSquare(square)
      return
    }

    if (selectedSquare === square) {
      setSelectedSquare(null)
      return
    }

    if (tryMove(selectedSquare, square)) return
    markInvalidMove(square)
    if (piece && piece.color === chess.turn()) {
      setSelectedSquare(square)
    } else {
      setSelectedSquare(null)
    }
  }

  useEffect(() => {
    let cancelled = false

    const initCamera = async () => {
      try {
        const stream =
          streamRef.current ??
          (await navigator.mediaDevices.getUserMedia({
            video: { facingMode: 'user', width: { ideal: 1280 }, height: { ideal: 720 } },
          }))
        if (cancelled) return

        streamRef.current = stream
        if (!videoRef.current) return

        if (videoRef.current.srcObject !== stream) {
          videoRef.current.srcObject = stream
        }
        if (videoRef.current.paused) {
          await videoRef.current.play()
        }

        const fileset = await FilesetResolver.forVisionTasks(VISION_WASM_URL)
        if (cancelled) return

        handRef.current?.close()
        handRef.current = await HandLandmarker.createFromOptions(fileset, {
          baseOptions: {
            modelAssetPath:
              'https://storage.googleapis.com/mediapipe-models/hand_landmarker/hand_landmarker/float16/1/hand_landmarker.task',
          },
          runningMode: 'VIDEO',
          numHands: 1,
        })
        if (cancelled) return

        setCameraError(null)
        setCameraReady(true)

        const loop = () => {
          const video = videoRef.current
          const hand = handRef.current

          try {
            if (video && hand && video.readyState >= 2) {
              const result = hand.detectForVideo(video, performance.now())
              const landmarks = result.landmarks[0]

              if (landmarks) {
                const indexTip = landmarks[8]
                const thumbTip = landmarks[4]

                setFinger({ x: indexTip.x, y: indexTip.y, visible: true })

                const x = (1 - indexTip.x) * window.innerWidth
                const y = indexTip.y * window.innerHeight

                setCursor((prev) => ({
                  x: prev.x * 0.55 + x * 0.45,
                  y: prev.y * 0.55 + y * 0.45,
                  visible: true,
                }))

                const boardRect = boardRef.current?.getBoundingClientRect() ?? null
                setHoverSquare(squareFromPoint(x, y, boardRect))
                if (
                  boardRect &&
                  x >= boardRect.left &&
                  x <= boardRect.right &&
                  y >= boardRect.top &&
                  y <= boardRect.bottom
                ) {
                  setBoardPointer({
                    x: x - boardRect.left,
                    y: y - boardRect.top,
                    visible: true,
                  })
                } else {
                  setBoardPointer((prev) => ({ ...prev, visible: false }))
                }

                const pinchDistance = Math.hypot(indexTip.x - thumbTip.x, indexTip.y - thumbTip.y)
                setPinchClosed((prev) =>
                  prev ? pinchDistance < PINCH_OPEN : pinchDistance < PINCH_CLOSE,
                )
              } else {
                setCursor((prev) => ({ ...prev, visible: false }))
                setFinger((prev) => ({ ...prev, visible: false }))
                setBoardPointer((prev) => ({ ...prev, visible: false }))
                setHoverSquare(null)
              }
            }
          } catch {
            setCameraReady(false)
            setCameraError('Se reinició el detector de mano. Espera un momento...')
            setCursor((prev) => ({ ...prev, visible: false }))
            setFinger((prev) => ({ ...prev, visible: false }))
            setBoardPointer((prev) => ({ ...prev, visible: false }))
            setPinchClosed(false)
            setHoverSquare(null)
            handRef.current?.close()
            handRef.current = null

            if (retryTimerRef.current === null) {
              retryTimerRef.current = window.setTimeout(() => {
                retryTimerRef.current = null
                void initCamera()
              }, 1000)
            }
            return
          }

          rafRef.current = requestAnimationFrame(loop)
        }

        loop()
      } catch {
        setCameraError('No se pudo iniciar la webcam. Permite acceso y recarga la página.')
      }
    }

    void initCamera()

    return () => {
      cancelled = true
      if (rafRef.current) cancelAnimationFrame(rafRef.current)
      if (retryTimerRef.current) window.clearTimeout(retryTimerRef.current)
      if (invalidTimerRef.current) window.clearTimeout(invalidTimerRef.current)
      streamRef.current?.getTracks().forEach((track) => track.stop())
      handRef.current?.close()
    }
  }, [])

  useEffect(() => {
    const chess = chessRef.current

    if (pinchClosed) {
      if (!grabbedSquare && hoverSquare) {
        const piece = chess.get(hoverSquare)
        if (piece && piece.color === chess.turn()) {
          setGrabbedSquare(hoverSquare)
          setSelectedSquare(hoverSquare)
        }
      }
      return
    }

    if (grabbedSquare && hoverSquare) {
      const valid = tryMove(grabbedSquare, hoverSquare)
      if (!valid) {
        markInvalidMove(hoverSquare)
        setSelectedSquare(grabbedSquare)
      }
    }
    if (grabbedSquare) setGrabbedSquare(null)
  }, [pinchClosed, hoverSquare, grabbedSquare])

  const restart = () => {
    chessRef.current = new Chess()
    setSelectedSquare(null)
    setGrabbedSquare(null)
    setHoverSquare(null)
    setInvalidSquare(null)
    setInvalidMoveHint('')
    setFen(chessRef.current.fen())
  }

  const gameOver = chessRef.current.isGameOver()

  const pinchStatusClass = pinchClosed ? 'pinch-closed' : 'pinch-open'
  const pinchStatusText = pinchClosed ? 'Pinza cerrada' : 'Pinza abierta'

  return (
    <main className="layout">
      {/* Top bar */}
      <div className="top-bar">
        <h1>
          Ajedrez <span>por Pinza</span>
        </h1>
        <div className="top-bar-right">
          {status && (
            <span className="turn-badge" style={{ color: 'var(--select)' }}>
              {status}
            </span>
          )}
          <span className="turn-badge">
            <span className={`turn-dot ${turn === 'w' ? 'white' : 'black'}`} />
            Turno: {turn === 'w' ? 'Blancas' : 'Negras'}
          </span>
        </div>
      </div>

      {/* Main content area */}
      <div className="main-content">
        {/* Board */}
        <section className="card board-panel">
          <div className="board-wrap">
            <div ref={boardRef} className="board" role="grid" aria-label="Tablero de ajedrez">
              {board.map((row, rowIndex) =>
                row.map((piece, colIndex) => {
                  const square = `${FILES[colIndex]}${8 - rowIndex}` as Square
                  const isDark = (rowIndex + colIndex) % 2 === 1
                  const isSelected = selectedSquare === square
                  const isHover = hoverSquare === square && cursor.visible
                  const isTarget = legalTargets.has(square)
                  const isInvalid = invalidSquare === square

                  return (
                    <button
                      key={square}
                      type="button"
                      className={[
                        'square',
                        isDark ? 'dark' : 'light',
                        isSelected ? 'selected' : '',
                        isHover ? 'hover' : '',
                        isTarget ? 'target' : '',
                        isInvalid ? 'invalid' : '',
                      ]
                        .filter(Boolean)
                        .join(' ')}
                      onClick={() => handleSquarePress(square)}
                      aria-label={`Casilla ${square}`}
                    >
                      {piece && !(grabbedSquare === square && pinchClosed && cursor.visible)
                        ? PIECES[`${piece.color}${piece.type}`]
                        : ''}
                    </button>
                  )
                }),
              )}
            </div>

            {boardPointer.visible && (
              <div
                className={`board-aim ${pinchClosed ? 'closed' : 'open'}`}
                style={{ transform: `translate(${boardPointer.x - 11}px, ${boardPointer.y - 11}px)` }}
              />
            )}

            {pinchClosed && grabbedPieceSymbol && cursor.visible && (
              <div
                className="drag-piece"
                style={{ transform: `translate(${cursor.x - 20}px, ${cursor.y - 20}px)` }}
              >
                {grabbedPieceSymbol}
              </div>
            )}

            {cursor.visible && (
              <div
                className={`hand-cursor ${pinchClosed ? 'closed' : 'open'}`}
                style={{ transform: `translate(${cursor.x - 15}px, ${cursor.y - 15}px)` }}
              />
            )}
          </div>

          <div className="controls">
            <div style={{ display: 'flex', gap: '0.5rem' }}>
              <button type="button" className="btn btn-primary" onClick={restart}>
                {gameOver ? '↻ Nueva partida' : '↻ Reiniciar'}
              </button>
            </div>
            <span className={`status-text ${invalidMoveHint ? 'status-error' : pinchStatusClass}`}>
              {invalidMoveHint || pinchStatusText}
            </span>
          </div>
        </section>

        {/* Camera sidebar */}
        <aside className="card camera-panel">
          <div className="camera-panel-header">
            <span className="camera-icon" />
            <h2>Cámara</h2>
            {cameraReady && <span className="camera-live-dot" />}
          </div>

          <div className="camera-body">
            <div className="camera-wrap">
              <video ref={videoRef} autoPlay playsInline muted className="camera" />
              {finger.visible && (
                <div
                  className={`camera-finger ${pinchClosed ? 'closed' : 'open'}`}
                  style={{ left: `${(1 - finger.x) * 100}%`, top: `${finger.y * 100}%` }}
                />
              )}
            </div>
          </div>

          <div className="instructions">
            <p className="instructions-title">Cómo jugar</p>
            <ol className="instruction-list">
              <li className="instruction-item">
                <span className="instruction-number">1</span>
                Mueve el dedo índice para apuntar a una pieza
              </li>
              <li className="instruction-item">
                <span className="instruction-number">2</span>
                Cierra la pinza (pulgar + índice) para agarrar
              </li>
              <li className="instruction-item">
                <span className="instruction-number">3</span>
                Mueve la mano y abre la pinza para soltar
              </li>
            </ol>
          </div>

          {(!cameraReady || cameraError) && (
            <div className="camera-status">
              {!cameraReady && !cameraError && (
                <p>
                  <span className="loading-spinner" />
                  Inicializando detector de mano…
                </p>
              )}
              {cameraError && <p className="error">{cameraError}</p>}
            </div>
          )}
        </aside>
      </div>
    </main>
  )
}

export default App
