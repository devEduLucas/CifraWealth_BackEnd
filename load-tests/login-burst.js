import http from "k6/http";
import { check } from "k6";

const baseUrl = (__ENV.BASE_URL || "").replace(/\/+$/, "");
const email = __ENV.TEST_EMAIL;
const password = __ENV.TEST_PASSWORD;
const vus = Number(__ENV.VUS || 10);

if (!baseUrl || !email || !password) {
  throw new Error("Defina BASE_URL, TEST_EMAIL e TEST_PASSWORD. Use somente homologação.");
}
if (!Number.isInteger(vus) || vus < 1 || vus > 25) {
  throw new Error("VUS deve ser um inteiro entre 1 e 25 para respeitar o limite padrão de login por IP.");
}

export const options = {
  scenarios: {
    simultaneous_logins: {
      executor: "per-vu-iterations",
      vus,
      iterations: 1,
      maxDuration: "2m",
    },
  },
  thresholds: {
    http_req_failed: ["rate<0.01"],
    http_req_duration: ["p(95)<1500", "p(99)<3000"],
  },
};

export default function () {
  const response = http.post(
    `${baseUrl}/api/auth/login`,
    JSON.stringify({ email, password }),
    { headers: { "Content-Type": "application/json" }, tags: { endpoint: "auth_login" } },
  );

  check(response, {
    "login responde HTTP 200": (res) => res.status === 200,
    "login retorna JWT": (res) => Boolean(res.json("token")),
    "login retorna usuário": (res) => Boolean(res.json("user.id_usuario")),
  });
}
