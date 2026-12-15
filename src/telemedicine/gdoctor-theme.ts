import { GteleTheme } from './gtele.client';

type PlatformBranding = {
  primary_color: string | null;
  secondary_color: string | null;
  header_logo_path: string | null;
} | null;

// Mesmo formato aceito pelo gtele-server: o valor vira uma CSS var no gtele-web
const SAFE_COLOR =
  /^(#[0-9a-fA-F]{3,8}|(rgb|hsl|oklch)a?\([0-9a-zA-Z\s.,%/+-]+\))$/;

function safeColor(value: string | null | undefined) {
  const color = value?.trim();

  return color && color.length <= 64 && SAFE_COLOR.test(color)
    ? color
    : undefined;
}

// O gtele-server só aceita logo por https em produção; fora dela também aceita http (ambiente local).
// Sem URL pública configurada ou com URL inválida o logo é omitido, sem derrubar o ticket.
function resolveLogoUrl(logoPath: string | null) {
  if (!logoPath) {
    return undefined;
  }

  const url = /^https?:\/\//i.test(logoPath)
    ? logoPath
    : `${(process.env.API_PUBLIC_URL ?? '').replace(/\/+$/, '')}${logoPath}`;

  const allowed =
    url.startsWith('https://') ||
    (process.env.NODE_ENV !== 'production' && url.startsWith('http://'));

  return allowed && url.length <= 2048 ? url : undefined;
}

// White label do GDoctor: cores e logo do cabeçalho definidos pelo admin em Branding
export function buildGdoctorTheme(branding: PlatformBranding): GteleTheme {
  const theme: GteleTheme = { kind: 'gdoctor' };

  if (!branding) {
    return theme;
  }

  const primary = safeColor(branding.primary_color);
  if (primary) {
    theme.primary_color = primary;
  }

  const secondary = safeColor(branding.secondary_color);
  if (secondary) {
    theme.secondary_color = secondary;
  }

  const logoUrl = resolveLogoUrl(branding.header_logo_path);
  if (logoUrl) {
    theme.logo_url = logoUrl;
  }

  return theme;
}
