export async function dragRailItem(source: HTMLElement, target: HTMLElement): Promise<void> {
  const from = source.getBoundingClientRect()
  const to = target.getBoundingClientRect()
  const startX = from.left + from.width / 2
  const startY = from.top + from.height / 2
  const endX = to.left + to.width / 2
  const endY = to.top + to.height / 2
  const dispatch = async (type: string, clientX: number, clientY: number) => {
    const receiver = type === 'pointerdown' ? source : document
    receiver.dispatchEvent(
      new PointerEvent(type, {
        bubbles: true,
        button: 0,
        isPrimary: true,
        pointerId: 1,
        clientX,
        clientY
      })
    )
    await new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)))
  }
  await dispatch('pointerdown', startX, startY)
  await dispatch('pointermove', startX, startY + (endY >= startY ? 10 : -10))
  await dispatch('pointermove', endX, endY)
  await dispatch('pointerup', endX, endY)
}
