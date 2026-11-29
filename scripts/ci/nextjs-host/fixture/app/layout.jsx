// Each published package's stylesheet, as a host app imports it.
import "@loomboard/chat/styles.css";
import "@loomboard/workflow/styles.css";

export default function RootLayout({ children }) {
  return (
    <html>
      <body>{children}</body>
    </html>
  );
}
