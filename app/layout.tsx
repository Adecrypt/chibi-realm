import "./globals.css";
export const metadata = { title: "Chibi Realm — 1,111 tiny chibis. One big realm.", description: "The official Chibi Realm website: live floor, shop the floor, Realm Cards, census, holder hub, offers, listings and upcoming drops." };
export default function RootLayout({ children }: { children: React.ReactNode }) {
  return <html lang="en"><body>{children}</body></html>;
}
