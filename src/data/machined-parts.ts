export const machinedParts = [
  { id: 'mounting-brackets', title: 'Mounting Brackets', process: 'CNC Milling', application: 'Equipment mounting & positioning', description: 'Custom brackets and supports for mounting sensors, tooling and mechanical assemblies to your equipment.', features: ['Mounting faces and hole positions', 'Slots, pockets and tool access', 'Assembly clearances and edge requirements'], image: 'mounting-bracket-main.webp', gallery: ['mounting-bracket-angle.webp', 'mounting-bracket-detail.webp'] },
  { id: 'machined-blocks', title: 'Machined Blocks', process: 'CNC Milling', application: 'Locating & assembly interfaces', description: 'Drawing-based blocks and mounting bases with machined faces, pockets and hole patterns for industrial assemblies.', features: ['Datum faces and locating features', 'Bore positions and depths', 'Flatness and perpendicularity requirements'], image: 'machined-block-main.webp', gallery: ['machined-block-pocket.webp', 'machined-block-threaded-hole.webp'] },
  { id: 'precision-shafts', title: 'Precision Shafts', process: 'CNC Turning', application: 'Rotating & guiding assemblies', description: 'Stepped shafts and rotational components reviewed around bearing seats, mating parts and functional surfaces.', features: ['Diameter fits and shoulder locations', 'Runout and concentricity requirements', 'Surface finish on mating features'], image: 'precision-shaft-main.webp', gallery: ['precision-shaft-keyway-threads.webp', 'precision-shaft-detail.webp', 'precision-shaft-end.webp'] },
  { id: 'bushings-sleeves', title: 'Bushings & Sleeves', process: 'CNC Turning', application: 'Spacing, guiding & fitted interfaces', description: 'Custom bushings, sleeves and spacers for assemblies that require defined internal and external dimensions.', features: ['Bore and outside diameter fits', 'Wall thickness and overall length', 'End faces, chamfers and surface finish'], image: 'bushings-sleeves-main.webp', gallery: ['bushings-sleeves-arrangement.webp', 'bushings-sleeves-cross-section.webp'] },
  { id: 'custom-connectors', title: 'Custom Connectors', process: 'CNC Turning', application: 'Mechanical connections & adapters', description: 'Drawing-based metal adapters and connecting components with project-specific interfaces and turned features.', features: ['Thread standards and mating interfaces', 'Shoulder positions and bore geometry', 'Secondary machining requirements'], image: 'custom-connectors-main.webp', gallery: ['custom-connectors-coupling.webp', 'custom-connectors-assembly.webp', 'custom-connectors-threaded-fitting.webp'] },
  { id: 'plates-housings', title: 'Plates & Housings', process: 'CNC Milling', application: 'Equipment structures & enclosures', description: 'Machined plates and housing concepts for supporting, locating or enclosing components in industrial equipment.', features: ['Pocket geometry and wall thickness', 'Mounting patterns and datum references', 'Functional and cosmetic surfaces'], image: 'plates-housings-main.webp', gallery: ['plates-housings-flange.webp', 'plates-housings-corner.webp'] },
] as const;

export type MachinedPartId = typeof machinedParts[number]['id'];

type PageTranslator = (key: string) => string;

export function localizeMachinedParts(t: PageTranslator) {
  return machinedParts.map(part => {
    const key = `machined_parts.${part.id.replaceAll('-', '_')}`;
    return {
      ...part,
      title: t(`${key}.title`),
      processLabel: t(`${key}.process`),
      application: t(`${key}.application`),
      description: t(`${key}.description`),
      features: part.features.map((_, index) => t(`${key}.features.${index}`)),
    };
  });
}
