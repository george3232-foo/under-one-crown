# Build prompt — Under One Crown

Create a photoreal, editable Blender study of a single, mature Indian banyan (*Ficus benghalensis*) in a quiet, seasonally dry tropical clearing. The tree should feel large enough to walk beneath and old enough to have made its own grove. Show one massive founding bole that opens into a low, irregular, laterally spreading crown, then let the viewer discover that its outer trunks have grown down from its limbs. Treat this as a plausible individual with its central trunk intact, inspired by mature banyans in India.

## Reference observations to translate into geometry

- Kew and NParks describe a broad-crowned fig around 30 m tall at the upper end of its range, with aerial roots that mature into pillar-like trunks. Work in metres and target a crown about 50–60 m across by 20–24 m tall. The span should dominate the height; make the outline off-centre with overlapping, flattened tiers and a few clear skylight gaps.
- The Botanical Survey of India describes the Great Banyan's tremendous lateral spread and thousands of anchored roots. In Rahul O R's photo, branches take strong horizontal detours, then kink upward or fork above the props; the pillars vary in diameter and lean. In Abhijit Kar Gupta's underside photo, dark branches and parallel roots frame strips of sunlit ground. Build the connections and depth visible in those photographs, at an individual-tree scale.
- The IISc Herbarium JCB describes relatively smooth, grey-brown, fluted and buttressed bark. Get the large-scale trunk ridges from geometry first; use low-relief, directional surface detail and intermittent lichen for the smaller scales. Avoid deep, uniform fissures or orange bark on old growth.
- Flora of North America describes simple, leathery, broad ovate leaves with entire margins, a slightly heart-shaped base, a rounded tip, and five to seven pairs of lateral veins. Model curved, individually shaded blades with short petioles and visible midrib structure, typically 0.13–0.24 m long in this scene. Use an olive-green to yellow-green range with darker, slightly waxy top faces and a paler, light-transmitting underside.

## Structure and growth

1. Block out a 4–5 m compound bole with an asymmetric root flare, a low multi-way fork, and roughly a dozen long primary leaders of different age, direction and elevation. Shape the leaders with changes in curvature and taper; most of the weight should travel sideways before new growth sweeps up. Add subordinate branches at believable collars, then finer shoots at staggered intervals. Blend large wood junctions into one continuous surface and retain long, shallow axial flutes. Keep a route through the roots and rooms of open air under the canopy.
2. Populate the undersides of selected leaders with several ages of root. Include heavy, ground-reaching props with basal flares; slimmer established roots in uneven groups; and clustered, tapered young strands that stop at different heights. Tie every strand to a limb and take mature roots below the local soil surface. Let individual roots sway, braid loosely, or separate into fans; group them by limb, with generous clearings between curtains.
3. Add recognizable bark cues at three scales: width and spiral of the main flutes, local mottled grey / warm mineral colour with sparse lichen and moss near ground-facing pockets, then subtle ridged bump in metres. Use similar but warmer and smoother shaders on recent aerial growth and twigs. Leave the underside dark enough to have depth and light enough that the limb-to-prop junctions can be read.

## Live canopy system

4. Put low, irregular closed growth envelopes around groups of attached terminal shoots. Build overlapping leaf-bearing shelves and scalloped extremities, with some sparse lower sprigs and deliberate holes between the big limbs. Keep the volume itself out of the render. In Geometry Nodes, voxelize the envelopes, distribute the interior canopy points, and combine the result with exact points on selected shoot tips.
5. Prune interior candidates near structural wood or out of reach of a supporting twig. Use a skylight ray against the growth envelopes to bias thinning toward covered regions, with spatial noise to break up density in patches. Retain a portion of shaded growth. Run fine connectors from sampled volume points to the nearest supporting twig so cutaway or low perspectives don't reveal unsupported sprays.
6. Instance five different modeled, branching leaf sprays with seeded choice, varied azimuth and modest pitch/roll. Vary scale within a botanical range; use coherent noise to prevent uniformly even spacing. Keep the leaf geometry instanced. Expose seed, volume density, shade thinning, wood clearance, reach, and spray size in a labeled modifier; save the source meshes and textures in the project.

## Photography and acceptance

7. Set the tree in a shallow, irregular clearing with warm soil, fallen leaves, a few stones, scattered grass, and secondary vegetation beyond it. Keep the landscape subordinate. Use low, warm directional daylight plus cooler open-sky fill. Let light pass through the thinner leaves and form convincing pooled shadows across the shaded ground. Use photographic tone mapping and a restrained earth-and-green palette.
8. Make two Cycles images: a wide environmental portrait with the entire crown and believable foreground scale, and an eye-level photograph from under the canopy emphasizing root curtains, bark and load-bearing limbs. Inspect front, side, high oblique and top views, and check normals, mesh closure where appropriate, contact with the terrain, canopy instances and geometry-node warnings. Review both shots before saving the final scene. Keep the view and outliner legible so the tree can be explored and the canopy tuned in Blender.

## References

- [Kew Science — *Ficus benghalensis* species profile](https://powo.science.kew.org/taxon/urn:lsid:ipni.org:names:852482-1/general-information)
- [NParks Flora & Fauna Web — *Ficus benghalensis*](https://www.nparks.gov.sg/florafaunaweb/flora/2/8/2899)
- [IISc Herbarium JCB — Digital Flora of Eastern Ghats](https://indiaflora-ces.iisc.ac.in/EasternGhats/herbsheet.php?cat=4&id=2409)
- [Flora of North America — *Ficus benghalensis*](https://floranorthamerica.org/Ficus_benghalensis)
- [Botanical Survey of India — The Great Banyan, Howrah](https://bsi.gov.in/garden-page/en?rcu=140%2C39)
- [Rahul O R — The Great Banyan Tree, 2016 (CC BY-SA 4.0)](https://commons.wikimedia.org/wiki/File:The_great_banyan_tree.jpg), visual reference for limb and prop-root architecture.
- [Abhijit Kar Gupta — Sunrays filtering through the Great Banyan Tree prop roots, 2012 (CC BY 2.0)](https://commons.wikimedia.org/wiki/File:Sunrays_filtering_through_the_Great_Banyan_Tree_prop_roots_(8308557373).jpg), visual reference for the underside and dappled light.

## Surface inputs used in the finished scene

- [Japanese Camphor Bark by Charlotte Baglioni, Poly Haven (CC0)](https://polyhaven.com/a/japanese_camphor_bark): shallow bark grain layered over the model's ash-grey coloration. The banyan morphology is modeled from the botanical and photographic references above.
- [Forest Floor by eye-candy.xyz, Poly Haven (CC0)](https://polyhaven.com/a/forest_floor): albedo and relief for the loam, blended into the ground cover. The larger fallen leaves are modeled separately.
- [Kloofendal 38° Partly Cloudy (Pure Sky) by Greg Zaal and Jarod Guest, Poly Haven (CC0)](https://polyhaven.com/a/kloofendal_38d_partly_cloudy_puresky): photographic sky seen through the cameras. A separate sun and sky rig light the 3D geometry.
- Leaf vein and pigment atlas: authored for this scene. All image maps and a copy of this brief are stored in the `.blend`.
