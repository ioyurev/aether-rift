exports.handler = async (event) => {
	const { handler } = await import("./index.mjs");
	return handler(event);
};
