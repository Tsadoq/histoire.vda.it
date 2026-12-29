import type { Page } from '@playwright/test';
import { bestDirection, buildCut } from '../../src/map/cut';
import type { Place } from '../../src/map/surface';
import { metre } from '../../src/map/view';
import { photograph, pixelsOf } from './map';
import { matrixOf, settle, spotsOf, surface } from './map-alone';

/** The direction of a cut that opens without one, or its opposite. */
export const bestDirectionAt = (place: Place) => bestDirection(surface, place, 0);

/** The height of the ground in metres so many map units to the right of a place, seen from the side of a direction. */
const groundBeside = ({ x, y }: Place, direction: number, right: number) =>
  surface.height(x + Math.cos(direction) * right, y - Math.sin(direction) * right) / metre;

/** From where the camera looks, in radians; 0 is from the south, a quarter turn is from the east. */
export async function azimuthOf(page: Page) {
  const matrix = await matrixOf(page);
  return Math.atan2(-matrix[3]!, -matrix[11]!);
}

/** How steeply the camera looks down, in radians. */
export const pitchOf = async (page: Page) => Math.asin(-(await matrixOf(page))[7]!);

/** A place seen from the wall of a cut, in map units: so far to the right of the name, and so far before the wall. */
interface Spot {
  right: number;
  before?: number;
  /** In metres; that of the ground when it is not given. */
  height?: number;
}

/**
 * For each spot the colours that the map has so many pixels below it. The ground is painted black, so what is light is a
 * wall or the floor of a cut.
 */
async function coloursAt(page: Page, { x, y }: Place, direction: number, spots: Spot[]) {
  await settle(page);
  const photo = await pixelsOf(await photograph(page, 'canvas.map'));
  const [sin, cos] = [Math.sin(direction), Math.cos(direction)];
  const places = spots.map(({ right, before = 0, height }) => ({
    x: x + cos * right + sin * before,
    y: y - sin * right + cos * before,
    height: height === undefined ? undefined : height * metre,
  }));
  return (await spotsOf(page, places)).map((spot) => {
    const [across, down] = [Math.round(spot[0]), Math.round(spot[1])];
    return (below: number): readonly [red: number, green: number] => {
      const at = ((down + below) * photo.width + across) * 3;
      return across < 0 || across >= photo.width ? [0, 0] : [photo.data[at] ?? 0, photo.data[at + 1] ?? 0];
    };
  });
}

type Colours = Awaited<ReturnType<typeof coloursAt>>[number];

const share = (colours: Colours[], isRight: (colourAt: Colours) => boolean) => colours.filter(isRight).length / colours.length;
/** Light just below the ground and not above it. The red line counts as dark. */
const isOutline = (colourAt: Colours) => colourAt(6)[1] > 150 && colourAt(-6)[1] <= 150;
const isRed = (colourAt: Colours) =>
  [-3, -2, -1, 0, 1, 2, 3].some((below) => {
    const [red, green] = colourAt(below);
    return red > 150 && green < 90;
  });

/** Along the outline of the wall, to both sides of the name. */
const profile = [-8, -7, -6, -5, -4, 4, 5, 6, 7, 8].map((right) => ({ right }));

/** The share of the outline of the wall through a place that the visitor sees where the ground is. */
export const outlineSeen = async (page: Page, place: Place, direction: number) =>
  share(await coloursAt(page, place, direction, profile), isOutline);

/** The share of the outline along which a red line runs. */
export const lineSeen = async (page: Page, place: Place, direction: number) =>
  share(await coloursAt(page, place, direction, profile), isRed);

/** The share of nine spots all over the floor of a cut that are as light as the floor. */
export async function floorSeen(page: Page, place: Place, direction: number) {
  const { reach, depth, floor } = buildCut(surface, place, direction);
  const spots = [-0.7, 0, 0.7].flatMap((right) =>
    [0.1, 0.5, 0.9].map((before) => ({ right: right * reach, before: before * depth, height: floor / metre })),
  );
  return share(await coloursAt(page, place, direction, spots), (colourAt) => colourAt(0)[1] > 240);
}

/**
 * For the walls at both sides of the cut: the share that is there, darker than the wall
 * through the name and lighter than the ground, and the share along which a red line runs.
 */
export async function sidesSeen(page: Page, place: Place, direction: number) {
  const [sin, cos] = [Math.sin(direction), Math.cos(direction)];
  const { reach } = buildCut(surface, place, direction);
  const spots = [-reach, reach].flatMap((right) =>
    [10, 15, 20, 25, 30].map((before) => {
      const inFront = { x: place.x + sin * before, y: place.y + cos * before };
      return { right, before, top: groundBeside(inFront, direction, right) };
    }),
  );
  const walls = await coloursAt(page, place, direction, spots.map(({ top, ...spot }) => ({ ...spot, height: top - 150 })));
  const edges = await coloursAt(page, place, direction, spots.map(({ top, ...spot }) => ({ ...spot, height: top })));
  return {
    wall: share(walls, (colourAt) => colourAt(0)[1] > 160 && colourAt(0)[1] < 235),
    line: share(edges, isRed),
  };
}

/** How light the wall is, from 0 to 255, at the heights that are a multiple of 200 m, and halfway between them. */
export async function heightLines(page: Page, place: Place, direction: number) {
  const spots = profile.flatMap(({ right }) => {
    const top = groundBeside(place, direction, right);
    // The wall goes on for more than 300 m below its outline.
    return Array.from({ length: 50 }, (_, at) => ({ right, height: at * 100 })).filter(
      ({ height }) => height < top - 50 && height > top - 300,
    );
  });
  const colours = await coloursAt(page, place, direction, spots);
  const shades = (isLine: boolean) =>
    colours.flatMap((colourAt, at) =>
      (spots[at]!.height % 200 === 0) === isLine ? Math.min(colourAt(-1)[1], colourAt(0)[1], colourAt(1)[1]) : [],
    );
  return { on: shades(true), between: shades(false) };
}
