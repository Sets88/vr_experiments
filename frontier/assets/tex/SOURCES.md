# Photo materials

Surface photos from [Poly Haven](https://polyhaven.com/textures), licence CC0 (public domain, no attribution
required). Each file is the diffuse map of the asset below, resized to 512 × 512, converted to linear space,
evened out (large brightness patches removed) and normalised to a mean of 0.5: the game multiplies the block
colour by it, so the texture adds surface detail and keeps the game's own colours.

The number in the file name is the layer in the texture array; the names are `TEX_NAMES` in `js/blocks.js`.

| File | Poly Haven asset |
|---|---|
| 01_stone | rock_05 |
| 02_dirt | brown_mud_dry |
| 03_grass | leafy_grass |
| 04_sand | sand_01 |
| 05_gravel | gravel |
| 06_snow | snow_02 |
| 07_bark | bark_brown_02 |
| 08_planks | wood_planks |
| 09_brick | brick_wall_02 |
| 10_concrete | concrete_wall_006 |
| 11_metal | metal_plate_02 |
| 12_rust | rusty_metal_02 |
| 13_deeprock | rock_face |
| 14_leaves | forest_leaves_02 |
| 15_sandstone | sandstone_cracks |
| 16_slab | concrete_slab_wall |
| 17_clay | dirt |
| 18_tread | metal_plate |

## Ore inclusions

Files `19_ore_*` … `29_ore_*` are not photos: `gen_ore.py` in this folder draws them (run `python3 gen_ore.py .`,
needs numpy and Pillow). One file per ore pattern (`ORE_PATTERNS` in `js/orepat.js`), four variants in a 2 × 2
grid. The channels are data for the world shader: R — shading of the inclusion (0.5 is neutral), G — mask,
B — shadow on the rock around the inclusion (1 is none).
