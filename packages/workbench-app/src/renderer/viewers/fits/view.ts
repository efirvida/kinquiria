/** What is seen of a picture: the point in the middle, counted from its lower left corner, and how large one of its numbers is. */
export interface View {
  readonly x: number;
  readonly y: number;
  readonly scale: number;
}
export interface Size {
  readonly width: number;
  readonly height: number;
}
export interface Box extends Size {
  readonly x: number;
  readonly y: number;
}

/** The nearest that it is brought: one number is this many points of the screen. */
const NEAREST = 64;

export const whole = (picture: Size, screen: Size): View => ({
  x: picture.width / 2,
  y: picture.height / 2,
  scale: Math.min(screen.width / picture.width, screen.height / picture.height),
});

/** Brought near or far, with the point of the picture under `at` of the screen where it is. */
export function brought(view: View, by: number, at: Size, picture: Size, screen: Size): View {
  const least = Math.min(1, whole(picture, screen).scale) / 2;
  const scale = Math.min(NEAREST, Math.max(least, view.scale * by));
  const [right, down] = [at.width - screen.width / 2, at.height - screen.height / 2];
  return kept(
    {
      x: view.x + right / view.scale - right / scale,
      y: view.y - down / view.scale + down / scale,
      scale,
    },
    picture,
  );
}

/** Moved by some points of the screen. */
export const moved = (view: View, right: number, down: number, picture: Size): View =>
  kept({ ...view, x: view.x - right / view.scale, y: view.y + down / view.scale }, picture);

/** The middle of the screen never leaves the picture. */
const kept = (view: View, { width, height }: Size): View => ({
  ...view,
  x: Math.min(width, Math.max(0, view.x)),
  y: Math.min(height, Math.max(0, view.y)),
});

/** The point of the picture under one of the screen. */
export const under = (view: View, at: Size, screen: Size): readonly [number, number] => [
  view.x + (at.width - screen.width / 2) / view.scale,
  view.y - (at.height - screen.height / 2) / view.scale,
];

/** The numbers that are on screen. */
export function seen(view: View, picture: Size, screen: Size): Box {
  const [wide, high] = [screen.width / view.scale / 2, screen.height / view.scale / 2];
  const x = Math.max(0, Math.floor(view.x - wide));
  const y = Math.max(0, Math.floor(view.y - high));
  return {
    x,
    y,
    width: Math.max(1, Math.min(picture.width, Math.ceil(view.x + wide)) - x),
    height: Math.max(1, Math.min(picture.height, Math.ceil(view.y + high)) - y),
  };
}
