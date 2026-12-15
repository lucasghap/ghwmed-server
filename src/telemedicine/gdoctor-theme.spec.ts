import { buildGdoctorTheme } from './gdoctor-theme';

describe('buildGdoctorTheme', () => {
  const originalPublicUrl = process.env.API_PUBLIC_URL;
  const originalNodeEnv = process.env.NODE_ENV;

  afterEach(() => {
    process.env.API_PUBLIC_URL = originalPublicUrl;
    process.env.NODE_ENV = originalNodeEnv;
  });

  const branding = {
    primary_color: '#0A84FF',
    secondary_color: '#12AB34',
    header_logo_path: '/uploads/branding/header_logo-1.png',
  };

  it('monta o tema com as cores e o logo do admin, com o logo em URL absoluta', () => {
    process.env.API_PUBLIC_URL = 'https://api.exemplo.com/';

    expect(buildGdoctorTheme(branding)).toEqual({
      kind: 'gdoctor',
      primary_color: '#0A84FF',
      secondary_color: '#12AB34',
      logo_url: 'https://api.exemplo.com/uploads/branding/header_logo-1.png',
    });
  });

  it('devolve só o tipo quando não há branding', () => {
    expect(buildGdoctorTheme(null)).toEqual({ kind: 'gdoctor' });
  });

  it('omite a cor inválida em vez de derrubar o ticket', () => {
    const theme = buildGdoctorTheme({
      ...branding,
      primary_color: 'red; background: url(x)',
      secondary_color: null,
    });

    expect(theme.primary_color).toBeUndefined();
    expect(theme.secondary_color).toBeUndefined();
  });

  it('omite o logo sem URL pública configurada', () => {
    delete process.env.API_PUBLIC_URL;

    expect(buildGdoctorTheme(branding).logo_url).toBeUndefined();
  });

  it('aceita logo por http só fora de produção', () => {
    process.env.API_PUBLIC_URL = 'http://localhost:3350';

    process.env.NODE_ENV = 'development';
    expect(buildGdoctorTheme(branding).logo_url).toBe(
      'http://localhost:3350/uploads/branding/header_logo-1.png',
    );

    process.env.NODE_ENV = 'production';
    expect(buildGdoctorTheme(branding).logo_url).toBeUndefined();
  });
});
