//! Camera-aware 60 CSS px touch-safe clustering grid (max 30x30 cells).
//! Keeps every 44 px cluster badge inside its own cell and preserves exact singleton coordinates.

/// The closest map zoom (`maxMapZoom` in src/index-format.ts). Records that a cluster still
/// groups there are listed (cluster-members), not zoomed.
pub const MAX_MAP_ZOOM: i32 = 19;
/// Badge width in CSS pixels (`separationPixels` in src/map-groups.ts).
pub const SEPARATION_PIXELS: f64 = 44.0;

/// Web Mercator pixel position at `zoom`, as `pixels` in src/map-groups.ts.
pub fn mercator_pixels(lon: f64, lat: f64, zoom: i32) -> (f64, f64) {
    let size = 256.0 * 2f64.powi(zoom);
    let sin = lat.to_radians().sin();
    (
        (lon + 180.0) / 360.0 * size,
        (0.5 - ((1.0 + sin) / (1.0 - sin)).ln() / (4.0 * std::f64::consts::PI)) * size,
    )
}

/// Whether no map zoom separates records spread over this box: at the closest zoom the box's
/// diagonal is at most one badge width, so every pair is within `SEPARATION_PIXELS` and the
/// closest-zoom partition of src/map-groups.ts draws them as one badge.
pub fn inseparable(min_lon: f64, min_lat: f64, max_lon: f64, max_lat: f64) -> bool {
    let (x0, y0) = mercator_pixels(min_lon, max_lat, MAX_MAP_ZOOM);
    let (x1, y1) = mercator_pixels(max_lon, min_lat, MAX_MAP_ZOOM);
    (x1 - x0).hypot(y1 - y0) <= SEPARATION_PIXELS
}

pub fn latitude_scale(viewport: [f64; 4]) -> f64 {
    let nearest = viewport[1]
        .max(-viewport[3])
        .clamp(0.0, 85.051_128_779_806_6);
    if nearest < 1e-7 {
        1.0
    } else {
        nearest.to_radians().cos()
    }
}

pub fn grid_divisions(span: f64, pixel_degrees: f64) -> i32 {
    if span < 60.0 * pixel_degrees {
        1
    } else {
        (span / (60.0 * pixel_degrees)).floor().min(30.0) as i32
    }
}

#[inline]
pub fn grid_cell(point: f64, lo: f64, hi: f64, divisions: i32) -> i32 {
    if divisions <= 1 || point <= lo {
        0
    } else if point >= hi {
        divisions - 1
    } else if (point - lo) * f64::from(divisions) < hi - lo {
        0
    } else {
        // The interior fraction is nonnegative. Truncating has the same result
        // as floor. Keep the order of the floating-point operations for boundary ties.
        ((((point - lo) / (hi - lo)) * f64::from(divisions)) as i32).min(divisions - 1)
    }
}

pub fn badge_position(
    mean: f64,
    lo: f64,
    hi: f64,
    cell: i32,
    divisions: i32,
    pixel_degrees: f64,
) -> f64 {
    if hi - lo < 1e-12 {
        return mean.clamp(lo, hi);
    }
    let width = (hi - lo) / f64::from(divisions);
    let margin = (24.0 * pixel_degrees).min(width / 2.0);
    // Both bounds from the same cell start, so rounding keeps them ordered (margin <= width / 2
    // gives margin <= width - margin exactly).
    let start = lo + f64::from(cell) * width;
    let min_pos = start + margin;
    let max_pos = (start + (width - margin)).max(min_pos);
    mean.clamp(min_pos, max_pos)
}

#[derive(Debug, Clone, Copy)]
pub struct GridParams {
    pub w: f64,
    pub s: f64,
    pub e: f64,
    pub n: f64,
    pub dx: f64,
    pub dy: f64,
    pub cols: i32,
    pub rows: i32,
    pub next_zoom: i32,
}

impl GridParams {
    pub fn from_viewport(viewport: [f64; 4], zoom: f64) -> Self {
        let [w, s, e, n] = viewport;
        let dx = 360.0 / (256.0 * 2.0_f64.powf(zoom));
        let dy = dx * latitude_scale(viewport);
        let cols = grid_divisions(e - w, dx);
        let rows = grid_divisions(n - s, dy);
        let next_zoom = (zoom.floor() as i32 + 1).min(MAX_MAP_ZOOM);
        Self {
            w,
            s,
            e,
            n,
            dx,
            dy,
            cols,
            rows,
            next_zoom,
        }
    }

    #[inline]
    pub fn inside(&self, lon: f64, lat: f64) -> bool {
        // Independent, side-effect-free comparisons avoid four unpredictable branches.
        (lon >= self.w) & (lon <= self.e) & (lat >= self.s) & (lat <= self.n)
    }

    #[inline]
    pub fn cell_of(&self, lon: f64, lat: f64) -> (i32, i32) {
        (
            grid_cell(lon, self.w, self.e, self.cols),
            grid_cell(lat, self.s, self.n, self.rows),
        )
    }

    pub fn badge_of(&self, mean_lon: f64, mean_lat: f64, gx: i32, gy: i32) -> [f64; 2] {
        [
            badge_position(mean_lon, self.w, self.e, gx, self.cols, self.dx),
            badge_position(mean_lat, self.s, self.n, gy, self.rows, self.dy),
        ]
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn handles_tiny_and_equatorial_viewports() {
        let params = GridParams::from_viewport([-1e-13, -1e-13, 1e-13, 1e-13], 24.0);
        assert_eq!(params.cols, 1);
        assert_eq!(params.rows, 1);
        let pos = params.badge_of(0.0, 0.0, 0, 0);
        assert!(pos[0].is_finite() && pos[1].is_finite());
    }

    #[test]
    fn coincident_records_are_inseparable() {
        assert!(inseparable(-0.1, 51.5, -0.1, 51.5));
        // About 30 px apart at zoom 19 (one pixel is about 0.19 m here).
        assert!(inseparable(
            -0.1,
            51.5,
            -0.1 + 30.0 * 360.0 / (256.0 * 2f64.powi(19)),
            51.5
        ));
        assert!(!inseparable(-0.1, 51.5, -0.099, 51.5), "about 370 px apart");
        // 40 px apart on each axis: 57 px diagonally, two dots at zoom 19.
        let d = 40.0 * 360.0 / (256.0 * 2f64.powi(19));
        assert!(!inseparable(-0.1, 51.5 - d / 1.6, -0.1 + d, 51.5));
    }

    /// A narrow single-cell viewport across the prime meridian (London, zoom 12): computing the
    /// clamp bounds from opposite cell edges made the lower bound round above the upper one and
    /// `f64::clamp` panicked.
    #[test]
    fn narrow_cells_across_zero_keep_ordered_bounds() {
        let viewport = [-0.0017262915075670793, 51.5, 0.012136998677153383, 51.51];
        let params = GridParams::from_viewport(viewport, 12.0);
        assert_eq!(params.cols, 1);
        let [lon, lat] = params.badge_of(0.001, 51.505, 0, 0);
        assert!(
            lon >= viewport[0] && lon <= viewport[2] && lat >= viewport[1] && lat <= viewport[3]
        );
    }

    #[test]
    fn caps_grid_at_30x30() {
        let params = GridParams::from_viewport([-0.5, 51.3, 0.3, 51.7], 18.0);
        assert_eq!(params.cols, 30);
        assert_eq!(params.rows, 30);
    }
}

#[cfg(test)]
mod boundary_tests {
    use super::*;
    #[test]
    fn exact_edges_and_adjacent_floats_keep_the_original_partition() {
        for (lo, hi) in [
            (-180.0_f64, 180.0),
            (-118.42, -118.04),
            (0.0, 1.0),
            (22.0, 22.0 + 1e-10),
        ] {
            for n in 1..=30 {
                for j in 0..=n {
                    let edge = lo + (hi - lo) * f64::from(j) / f64::from(n);
                    for p in [edge.next_down(), edge, edge.next_up()] {
                        let expected = if n <= 1 || p <= lo {
                            0
                        } else if p >= hi {
                            n - 1
                        } else if (p - lo) * f64::from(n) < hi - lo {
                            0
                        } else {
                            (((p - lo) / (hi - lo)) * f64::from(n))
                                .floor()
                                .min(f64::from(n - 1)) as i32
                        };
                        assert_eq!(grid_cell(p, lo, hi, n), expected);
                    }
                }
            }
        }
        let grid = GridParams::from_viewport([-1.0, -2.0, 1.0, 2.0], 11.0);
        for x in [
            -1.0_f64.next_up(),
            -1.0,
            0.0,
            1.0,
            1.0_f64.next_up(),
            f64::NAN,
        ] {
            for y in [
                -2.0_f64.next_up(),
                -2.0,
                0.0,
                2.0,
                2.0_f64.next_up(),
                f64::NAN,
            ] {
                assert_eq!(
                    grid.inside(x, y),
                    (-1.0..=1.0).contains(&x) && (-2.0..=2.0).contains(&y)
                );
            }
        }
    }
}
