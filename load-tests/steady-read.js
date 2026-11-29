import http from "k6/http";
import { check, sleep } from "k6";

const baseUrl = (__ENV.BASE_URL || "").replace(/\/+$/, "");
const email = __ENV.TEST_EMAIL;
const password = __ENV.TEST_PASSWORD;

if (!baseUrl || !email || !password) {
  throw new Error("Defina BASE_URL, TEST_EMAIL e TEST_PASSWORD. Use somente homologação.");
}

export const options = {
  stages: [
    { duration: "1m", target: 1 },
    { duration: "1m", target: 5 },
    { duration: "1m", target: 10 },
    { duration: "1m", target: 20 },
    { duration: "1m", target: 40 },
    { duration: "1m", target: 80 },
    { duration: "1m", target: 0 },
  ],
  thresholds: {
    http_req_failed: ["rate<0.01"],
    http_req_duration: ["p(95)<1000", "p(99)<2500"],
  },
};

export function setup() {
  const response = http.post(
    `${baseUrl}/api/auth/login`,
    JSON.stringify({ email, password }),
    { headers: { "Content-Type": "application/json" }, tags: { endpoint: "setup_login" } },
  );

  if (response.status !== 200) {
    throw new Error(`Não foi possível autenticar o usuário de teste: HTTP ${response.status}`);
  }

  return { token: response.json("token") };
}

export default function (data) {
  const headers = { Authorization: `Bearer ${data.token}` };

  const dashboard = http.get(`${baseUrl}/api/dashboard`, {
    headers, tags: { endpoint: "dashboard" },
  });
  check(dashboard, { "dashboard HTTP 200": (res) => res.status === 200 });

  const history = http.get(
    `${baseUrl}/api/transactions?view=page&pageNumber=1&pageSize=20`,
    { headers, tags: { endpoint: "transaction_history" } },
  );
  check(history, { "histórico HTTP 200": (res) => res.status === 200 });

  const categories = http.get(`${baseUrl}/api/categories`, {
    headers, tags: { endpoint: "categories" },
  });
  check(categories, { "categorias HTTP 200": (res) => res.status === 200 });

  sleep(1);
}
