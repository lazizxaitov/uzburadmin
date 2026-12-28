// Loaded only in the standalone test child. Nothing is sent over the network.
globalThis.fetch = async (url, init) => {
  if (url === "https://notify.eskiz.uz/api/auth/login") {
    return Response.json({ data: { token: "test-only" } });
  }
  if (url === "https://notify.eskiz.uz/api/message/sms/send") {
    const message = init.body.get("message");
    const otp = message.match(/\d{6}$/)?.[0];
    if (!otp) throw new Error("Missing verification code");
    await new Promise((resolve, reject) => {
      process.send({ phone: init.body.get("mobile_phone"), otp }, error => error ? reject(error) : resolve());
    });
    return Response.json({ ok: true });
  }
  if (process.env.TEST_POSTER_CATEGORIES && String(url).startsWith("https://fixture.joinposter.com/api/menu.getCategories?")) {
    return Response.json({ response: JSON.parse(process.env.TEST_POSTER_CATEGORIES) });
  }
  if (process.env.TEST_POSTER && String(url).startsWith("https://fixture.joinposter.com/api/menu.getProducts?")) {
    return Response.json({ response: JSON.parse(process.env.TEST_POSTER) });
  }
  if (process.env.TEST_IIKO && String(url).startsWith("http://127.0.0.1:9/api/")) {
    switch (new URL(url).pathname) {
      case "/api/v2/access_token": return Response.json({ token: "fixture" });
      case "/api/2/menu": return Response.json({ externalMenus: [{ id: "local" }] });
      case "/api/menu/v3/by_id": return Response.json(JSON.parse(process.env.TEST_IIKO));
    }
  }
  throw new Error("Unexpected outbound request in integration test");
};
