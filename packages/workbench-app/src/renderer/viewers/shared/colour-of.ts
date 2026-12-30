/** What a colour of the interface is now, for a canvas: red, green and blue, from 0 to 1. `inside`: where the name is known. */
export function colourOf(name: string, inside: HTMLElement): readonly [number, number, number] {
  const asked = document.createElement("span");
  asked.style.color = `var(${name})`;
  inside.append(asked);
  const page = document.createElement("canvas");
  page.width = 1;
  page.height = 1;
  const probe = page.getContext("2d", { willReadFrequently: true });
  if (probe !== null) probe.fillStyle = getComputedStyle(asked).color;
  asked.remove();
  probe?.fillRect(0, 0, 1, 1);
  const [red = 128, green = 128, blue = 128] = probe?.getImageData(0, 0, 1, 1).data ?? [];
  return [red / 255, green / 255, blue / 255];
}
