import { HEADERS_METADATA } from '@nestjs/common/constants.js';
import { CompaniesController } from './companies.controller.js';

function headers(handler: keyof CompaniesController) {
  return (Reflect.getMetadata(
    HEADERS_METADATA,
    CompaniesController.prototype[handler],
  ) ?? []) as { name: string; value: string }[];
}

describe('CompaniesController headers', () => {
  it('lets the app on the sibling host load the logo as an image', () => {
    expect(headers('logo')).toContainEqual({
      name: 'Cross-Origin-Resource-Policy',
      value: 'same-site',
    });
  });

  it('keeps every other route on the same-origin default', () => {
    const relaxed = Object.getOwnPropertyNames(CompaniesController.prototype)
      .filter((name) => name !== 'logo' && name !== 'constructor')
      .filter((name) =>
        headers(name as keyof CompaniesController).some(
          (h) => h.name === 'Cross-Origin-Resource-Policy',
        ),
      );
    expect(relaxed).toEqual([]);
  });
});
