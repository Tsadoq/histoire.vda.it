// The loops of tin.py that are too slow in numpy. A terrain is `rows` rows of `columns` cells from
// north to south, in metres, with a value below 0 outside the region. The eye stands at `row` and
// `column` of it, `height` metres above the sea. `curve` times the square of a distance is what the
// earth's curve takes from a height.
#include <math.h>

#define DIRECTIONS 36000 // lines of sight around the eye, one every hundredth of a degree
#define REACH 60000      // metres

enum { BEYOND = -1, OUTSIDE = -2 };

// Puts into `angle` the degrees above the horizontal under which the eye sees the ground `distance`
// metres away, `south` and `east` being the cells that one metre of that way makes. Returns the
// first of the four cells around that place, BEYOND past the map, or OUTSIDE the region.
static long look(const float *terrain, int rows, int columns, double row, double column,
                 double height, double curve, double south, double east, double distance,
                 double *angle) {
  double r = row + distance * south, c = column + distance * east;
  if (r < 1 || c < 1 || r >= rows - 2 || c >= columns - 2) return BEYOND;
  int top = r, left = c;
  long cell = (long)top * columns + left;
  const float *x = terrain + cell;
  if (x[0] < 0 || x[1] < 0 || x[columns] < 0 || x[columns + 1] < 0) return OUTSIDE;
  double p = r - top, q = c - left;
  double z = (1 - p) * ((1 - q) * x[0] + q * x[1]) + p * ((1 - q) * x[columns] + q * x[columns + 1]);
  *angle = atan2(z - height - distance * distance * curve, distance) * 180 / M_PI;
  return cell;
}

// Marks the four cells that start with `cell`.
static void mark(unsigned char *marks, long cell, int columns) {
  unsigned char *m = marks + cell;
  m[0] = m[1] = m[columns] = m[columns + 1] = 1;
}

static double next(double distance) { return distance + fmax(5, distance * .0011); }

// Marks in `seen` the ground that the eye sees, and what a ridge hides by less than `margin` degrees.
// Marks in `skyline` what lies highest in each direction, and less than `band` degrees below that.
void view(const float *terrain, int rows, int columns, double size, double row, double column,
          double height, double curve, double margin, double band, unsigned char *seen,
          unsigned char *skyline) {
  for (int i = 0; i < DIRECTIONS; i++) {
    double a = i * 2 * M_PI / DIRECTIONS, south = -cos(a) / size, east = sin(a) / size;
    double highest = -90, angle;
    for (int pass = 0; pass < 2; pass++)
      for (double d = 20; d < REACH; d = next(d)) {
        long cell = look(terrain, rows, columns, row, column, height, curve, south, east, d, &angle);
        if (cell == BEYOND) break;
        if (cell == OUTSIDE) continue;
        if (pass == 0) {
          if (angle > highest - margin) mark(seen, cell, columns);
          if (angle > highest) highest = angle;
        } else if (angle > highest - band) {
          mark(skyline, cell, columns);
        }
      }
  }
}

// How far the ground lies from each triangle: into `error` the largest distance over its cells, each
// divided by the tolerance of the cell, and into `worst` that cell, or -1 when the triangle leaves
// none out. A cell without a tolerance above 0 does not count. `points` holds column and row of each
// corner, `heights` its metres.
void errors(const float *terrain, const float *tolerance, int rows, int columns, const int *points,
            const float *heights, const int *triangles, int count, float *error, int *worst) {
  for (int t = 0; t < count; t++) {
    int a = triangles[3 * t], b = triangles[3 * t + 1], c = triangles[3 * t + 2];
    double ax = points[2 * a], ay = points[2 * a + 1];
    double bx = points[2 * b], by = points[2 * b + 1];
    double cx = points[2 * c], cy = points[2 * c + 1];
    double area = (by - cy) * (ax - cx) + (cx - bx) * (ay - cy);
    error[t] = 0;
    worst[t] = -1;
    if (area == 0) continue;
    int x0 = fmax(0, fmin(ax, fmin(bx, cx))), x1 = fmin(columns - 1, fmax(ax, fmax(bx, cx)));
    int y0 = fmax(0, fmin(ay, fmin(by, cy))), y1 = fmin(rows - 1, fmax(ay, fmax(by, cy)));
    for (int y = y0; y <= y1; y++)
      for (int x = x0; x <= x1; x++) {
        // The shares of the three corners in this cell.
        double u = ((by - cy) * (x - cx) + (cx - bx) * (y - cy)) / area;
        double v = ((cy - ay) * (x - cx) + (ax - cx) * (y - cy)) / area;
        double w = 1 - u - v;
        if (u < -1e-9 || v < -1e-9 || w < -1e-9) continue;
        long cell = (long)y * columns + x;
        if (tolerance[cell] <= 0) continue;
        double flat = u * heights[a] + v * heights[b] + w * heights[c];
        double e = fabs(terrain[cell] - flat) / tolerance[cell];
        if (e > error[t]) {
          error[t] = e;
          worst[t] = cell;
        }
      }
  }
}
