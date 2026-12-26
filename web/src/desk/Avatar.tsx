const COLORS = ['#ffe1c2', '#d5e8ff', '#d9f2e0', '#f3dcf5', '#ffe08f', '#dcdffb']

// The same person always gets the same color.
export function Avatar({ name }: { name: string }) {
  const letters = name.split(' ').map(word => word.charAt(0)).slice(0, 2).join('')
  const sum = [...name].reduce((total, letter) => total + letter.charCodeAt(0), 0)
  return <span className="avatar" style={{ background: COLORS[sum % COLORS.length] }} aria-hidden="true">{letters}</span>
}
