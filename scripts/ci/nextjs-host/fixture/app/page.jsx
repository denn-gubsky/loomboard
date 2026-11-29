"use client";
// Each package's whole entry, so the host bundler resolves every module and
// import the package ships, on the client and in the server render.
import * as Chat from "@loomboard/chat";
import * as Workflow from "@loomboard/workflow";

const packages = { Chat, Workflow };

export default function Page() {
  return (
    <ul>
      {Object.entries(packages).map(([name, mod]) => (
        <li key={name}>
          {name}: {Object.keys(mod).length} exports
        </li>
      ))}
    </ul>
  );
}
