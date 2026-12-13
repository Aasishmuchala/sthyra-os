import { mediaUrl } from './media';

describe('mediaUrl', () => {
  it("prefixes the sample's pictures with the app's base", () => {
    expect(mediaUrl('media/renders/veranza-01.jpg')).toBe('/media/renders/veranza-01.jpg');
    expect(mediaUrl('/media/renders/veranza-01.jpg')).toBe('/media/renders/veranza-01.jpg');
  });

  it("passes blob:, data: and the Guard's own pictures through as they are", () => {
    for (const src of ['blob:sthyra-app://bundle/1d2c', 'data:image/png;base64,iVBORw0KGgo=', 'sthyra-media://guard/pictures/pic-0001.png']) {
      expect(mediaUrl(src)).toBe(src);
    }
  });
});
