import "@fontsource-variable/inter";
import "./globals.css";
export const metadata = {
  title: "Tomato AI • Gateway",
  description: "Internal AI platform",
};
export default function Layout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <body>{children}</body>
    </html>
  );
}
