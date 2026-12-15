//! Camera-aware 60 CSS px touch-safe clustering grid (max 30x30 cells).
//! Keeps every 44 px cluster badge inside its own cell and preserves exact singleton coordinates.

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

pub fn grid_cell(point: f64, lo: f64, hi: f64, divisions: i32) -> i32 {
    if divisions <= 1 || point <= lo {
        0
    } else if point >= hi {
        divisions - 1
    } else if (point - lo) * f64::from(divisions) < hi - lo {
        0
    } else {
        (((point - lo) / (hi - lo)) * f64::from(divisions))
            .floor()
            .min(f64::from(divisions - 1)) as i32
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
        let next_zoom = (zoom.floor() as i32 + 1).min(24);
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

    pub fn inside(&self, lon: f64, lat: f64) -> bool {
        lon >= self.w && lon <= self.e && lat >= self.s && lat <= self.n
    }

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
