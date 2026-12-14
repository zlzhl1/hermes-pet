# Contributing

Use Windows, Node.js 26 and npm. Run `npm ci`, make a focused change, and run `npm run verify`. For a playback change, run the frame check from the README with a local pack you may use. For a host-only change, test it in an integrated desktop build and identify the host revision in your pull request.

- Describe expected behavior, actual behavior and the smallest reproduction.
- Keep the desktop source tree usable at its original relative paths. Put host-specific secrets, endpoints and branding outside this project.
- Include a regression test for a behavior change. Do not submit recordings of private chats, provider credentials, local profiles, or copyrighted media without permission.
- Keep upstream copyright notices. By contributing you confirm you have the necessary rights and submit your contribution under Apache-2.0 unless explicitly agreed otherwise.

Use the [security policy](SECURITY.md) for sensitive reports.
