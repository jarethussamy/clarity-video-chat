// Node module hook for the local lab server only: redirects the
// '@netlify/blobs' import inside the shipped Netlify functions to the
// in-memory lab shim, so the lab exercises the real handler code
// without a Netlify runtime. Registered by server/local.mjs when
// CLARITY_LAB=1, before the functions are imported.

export async function resolve(specifier, context, nextResolve) {
  if (specifier === "@netlify/blobs") {
    return {
      url: new URL("./lab-blobs-shim.mjs", import.meta.url).href,
      shortCircuit: true,
    };
  }
  return nextResolve(specifier, context);
}
