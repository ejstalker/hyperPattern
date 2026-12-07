// Composite the weighted-blended translucent cloth over the finished frame.
//
// The accumulation target stores `colour * coverage` and `coverage`; the
// reveal target stores the product of `1 - alpha`. Dividing the first and
// subtracting the second gives the same result no matter which triangle was
// drawn first.

@group(0) @binding(0) var accumTexture: texture_2d<f32>;
@group(0) @binding(1) var revealTexture: texture_2d<f32>;

@fragment
fn main(@builtin(position) position: vec4<f32>) -> @location(0) vec4<f32> {
    let coord = vec2<i32>(position.xy);
    let accum = textureLoad(accumTexture, coord, 0);
    let reveal = textureLoad(revealTexture, coord, 0).r;
    let alpha = 1.0 - reveal;
    if (alpha <= 0.0) {
        discard;
    }
    return vec4<f32>(accum.rgb / max(accum.a, 1e-4), alpha);
}
