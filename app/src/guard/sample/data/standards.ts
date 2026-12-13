// The studio standards a scene is checked against, in five groups.

import type { Standard } from '../../types';

export function seedStandards(): Standard[] {
  return [
    { id: 'std-01', group: 'naming', text: 'Object names are words joined by underscores, each starting with a capital.', enabled: true },
    { id: 'std-02', group: 'naming', text: 'Every camera is named C and two digits, such as C03.', enabled: true },
    { id: 'std-03', group: 'layers', text: 'Imported drawings sit on a layer that starts CAD_Import.', enabled: true },
    { id: 'std-04', group: 'layers', text: 'Every light sits on the LIGHTS layer.', enabled: true },
    { id: 'std-05', group: 'units', text: 'System units are millimetres.', enabled: true },
    { id: 'std-06', group: 'gamma', text: 'Gamma is 2.2 on input and output.', enabled: true },
    { id: 'std-07', group: 'locations', text: 'Textures live in the Project folder under Maps.', enabled: true },
    { id: 'std-08', group: 'locations', text: 'Proxies live in the Project folder under Proxies.', enabled: false },
  ];
}
