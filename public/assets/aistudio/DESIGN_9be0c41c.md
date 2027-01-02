# Concession Recon Engine: Design Spec

## Colors (light / dark)
- Brand navy `#131A22`, brand orange `#FF9900` (text on orange: `#131A22`)
- Page surface `#F3F5F8` / `#0D1218`
- Card `#FFFFFF` / `#131A22`
- Subtle fill `#F8FAFC` / `#1A222C`
- Text `#151C24` / `#F1F5F9`; secondary text `#44474B` / `#B8C1CE`
- Borders `#C5C6CB` / `#364152`
- Success `#146C2E` on `#E6F4EA` / `#A7F3D0` on `#0F3D29`
- Error `#BA1A1A` on `#FFDAD6` / `#FECACA` on `#5C1414`
- Selected chip `#FFEEE0` with orange border / `#4A2800`

## Typography
- Headings: Red Hat Text 600/700. Body and labels: Instrument Sans 400/600. IDs and times: Source Code Pro 500.
- Arabic: IBM Plex Sans Arabic (or Cairo), line height about 1.6.
- Sizes: page title 22px, section 18px, body 14px, label 13px, small 12px.

## Shape and spacing
- Radius: 10px default, 16px navbar, 24px cards and toolbars, full for buttons and chips.
- Spacing scale: 4, 8, 16, 24, 32px.

## Glass (navbar, toolbars, modals, pills only)
- Navbar: navy at 75% opacity, `backdrop-filter: blur(40px) saturate(150%)`, 1px white 25% border, shadow `inset 0 1px 0 rgba(255,255,255,.35), 0 12px 32px rgba(19,26,34,.22)`.
- Toolbar: card color at 65% opacity, same blur, 1px white 75% border (much fainter in dark mode), shadow `inset 0 1px 0 rgba(255,255,255,.9), 0 12px 32px rgba(19,26,34,.09)`.
- Tables and cards: solid.

## Background
Three fixed, softly blurred shapes behind everything: navy gradient circle top-left, orange rotated rounded rectangle top-right, navy/orange circle bottom-right. Opacity 15% to 55%.

## App icon
```svg
<svg viewBox="0 0 40 40" fill="none" xmlns="http://www.w3.org/2000/svg">
  <rect x="1" y="1" width="38" height="38" rx="10" fill="#131A22" stroke="rgba(255,255,255,0.35)" stroke-width="1.2"/>
  <path d="M10 12V28M14 12V24M18 12V20M22 12V17" stroke="#FF9900" stroke-width="2.2" stroke-linecap="round"/>
  <path d="M14 23.5L18.5 28L29.5 15.5" stroke="#FF9900" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"/>
</svg>
```

## Motion
State changes 120ms ease-out; surfaces enter 220ms `cubic-bezier(0.2,0,0,1)` and exit 150ms.
