const FLAKES = Array.from({ length: 26 }, () => {
  const size = 4 + Math.random() * 5
  const seconds = 14 + Math.random() * 12
  return {
    left: `${Math.random() * 100}%`,
    width: size,
    height: size,
    animationDuration: `${seconds}s`,
    // A negative delay starts a flake halfway down, so the page opens with snow already in the air.
    animationDelay: `-${Math.random() * seconds}s`,
  }
})

export function Snow() {
  return (
    <div className="snow" aria-hidden="true">
      {FLAKES.map((style, index) => <i key={index} style={style} />)}
    </div>
  )
}
