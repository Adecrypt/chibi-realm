import "./globals.css";
import type { Metadata } from "next";

const title = "Chibi Realm — 1,111 tiny chibis. One big realm.";
const description = "The official Chibi Realm website: live floor, shop the floor, Realm Cards, census, holder hub, offers, listings and upcoming drops.";
const logo = "https://i2c.seadn.io/collection/chibi-realm-936196791/image_type_logo/ae6a081fbd2f5425b958f41be40e64/b6ae6a081fbd2f5425b958f41be40e64.png";
const banner = "https://i2c.seadn.io/collection/chibi-realm-/image_type_hero_desktop/3e6d77f53868ddaddeccc7ca9b30de/903e6d77f53868ddaddeccc7ca9b30de.png";

export const metadata: Metadata = {
  metadataBase: new URL("https://chibi-realm.vercel.app"),
  title,
  description,
  icons: { icon: logo, apple: logo },
  openGraph: {
    title, description, url: "https://chibi-realm.vercel.app", siteName: "Chibi Realm",
    type: "website", images: [{ url: banner, alt: "Chibi Realm" }],
  },
  twitter: { card: "summary_large_image", title, description, images: [banner], site: "@chibirealm", creator: "@chibirealm" },
};
export default function RootLayout({ children }: { children: React.ReactNode }) {
  return <html lang="en"><body>{children}</body></html>;
}
