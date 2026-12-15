import com.google.gson.Gson;
import com.google.gson.GsonBuilder;
import com.google.gson.reflect.TypeToken;
import com.sun.net.httpserver.HttpExchange;
import com.sun.net.httpserver.HttpServer;

import javax.crypto.Mac;
import javax.crypto.SecretKeyFactory;
import javax.crypto.spec.PBEKeySpec;
import javax.crypto.spec.SecretKeySpec;
import java.io.IOException;
import java.net.InetSocketAddress;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.Path;
import java.security.MessageDigest;
import java.sql.Connection;
import java.sql.DriverManager;
import java.sql.PreparedStatement;
import java.sql.ResultSet;
import java.sql.ResultSetMetaData;
import java.sql.Statement;
import java.time.LocalDate;
import java.time.format.DateTimeFormatter;
import java.time.format.DateTimeParseException;
import java.util.ArrayList;
import java.util.Base64;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.concurrent.Executors;

/**
 * funcionarios-lab | API Java 21 (HttpServer do JDK + sqlite-jdbc + Gson, sem framework).
 * Mesmo contrato /api/v1 da stack de referência PHP. Porta 7070.
 * Executar: java -cp "lib/*" Api.java
 */
public class Api {
    static final String STACK = "java";
    static final int PORT = 7070;
    static final String SECRET = env("JWT_SECRET", "funcionarios-lab-secret-2026");
    static final String DB_PATH = env("LAB_DB_PATH", findDb());
    static final Gson GSON = new GsonBuilder().serializeNulls().disableHtmlEscaping().create();
    static final Set<String> STATUS = Set.of("ATIVO", "FERIAS", "AFASTADO", "DESLIGADO");
    static final Set<String> PARENTESCOS = Set.of("FILHO", "FILHA", "CONJUGE", "COMPANHEIRO", "ENTEADO", "ENTEADA", "PAI", "MAE", "OUTRO");
    static final Set<String> WRITE = Set.of("ADMIN", "RH");
    static final DateTimeFormatter FMT = DateTimeFormatter.ofPattern("yyyy-MM-dd");

    static String env(String k, String def) { String v = System.getenv(k); return v == null || v.isBlank() ? def : v; }
    static String findDb() {
        Path p = Path.of("").toAbsolutePath();
        while (p != null) {
            Path c = p.resolve("data").resolve("empresa.sqlite");
            if (Files.exists(c)) return c.toString();
            p = p.getParent();
        }
        return Path.of("data", "empresa.sqlite").toAbsolutePath().toString();
    }

    static class ApiEx extends RuntimeException {
        final int status; final Map<String, Object> extra;
        ApiEx(int status, String msg, Map<String, Object> extra) { super(msg); this.status = status; this.extra = extra == null ? Map.of() : extra; }
        ApiEx(int status, String msg) { this(status, msg, null); }
    }
    static ApiEx bad(Map<String, String> erros) { return new ApiEx(422, "Erro de validação", Map.of("detalhes", erros)); }

    // ------------------------------ banco ------------------------------
    static Connection conn() throws Exception {
        Connection c = DriverManager.getConnection("jdbc:sqlite:" + DB_PATH);
        try (Statement st = c.createStatement()) { st.execute("PRAGMA foreign_keys = ON; PRAGMA busy_timeout = 5000;"); }
        return c;
    }
    static Object bind(PreparedStatement ps, Object[] p) throws Exception {
        for (int i = 0; i < p.length; i++) {
            if (p[i] == null) ps.setNull(i + 1, java.sql.Types.NULL); else ps.setObject(i + 1, p[i]);
        }
        return ps;
    }
    static List<Map<String, Object>> query(String sql, Object... p) {
        try (Connection c = conn(); PreparedStatement ps = (PreparedStatement) bind(c.prepareStatement(sql), p); ResultSet rs = ps.executeQuery()) {
            List<Map<String, Object>> out = new ArrayList<>();
            ResultSetMetaData md = rs.getMetaData();
            while (rs.next()) {
                Map<String, Object> row = new LinkedHashMap<>();
                for (int i = 1; i <= md.getColumnCount(); i++) row.put(md.getColumnLabel(i), rs.getObject(i));
                out.add(row);
            }
            return out;
        } catch (Exception e) { throw new RuntimeException(e); }
    }
    static Map<String, Object> one(String sql, Object... p) { List<Map<String, Object>> l = query(sql, p); return l.isEmpty() ? null : l.get(0); }
    static int exec(String sql, Object... p) {
        try (Connection c = conn(); PreparedStatement ps = (PreparedStatement) bind(c.prepareStatement(sql), p)) { return ps.executeUpdate(); }
        catch (Exception e) { throw new RuntimeException(e); }
    }
    static int insert(String sql, Object... p) {
        try (Connection c = conn(); PreparedStatement ps = (PreparedStatement) bind(c.prepareStatement(sql, Statement.RETURN_GENERATED_KEYS), p)) {
            ps.executeUpdate();
            try (ResultSet k = ps.getGeneratedKeys()) { k.next(); return k.getInt(1); }
        } catch (Exception e) { throw new RuntimeException(e); }
    }

    // ------------------------------ helpers ------------------------------
    static String hoje() { return LocalDate.now().format(FMT); }
    static String onlyDigits(Object v) { return String.valueOf(v == null ? "" : v).replaceAll("\\D+", ""); }
    static String strOrNull(Object v, int max) {
        if (v == null) return null; String s = String.valueOf(v).trim();
        return s.isEmpty() ? null : s.substring(0, Math.min(max, s.length()));
    }
    static Integer toInt(Object v) {
        if (v == null) return null;
        if (v instanceof Number n) return n.intValue();
        try { return Integer.parseInt(String.valueOf(v).trim()); } catch (Exception e) { return null; }
    }
    static Double toDouble(Object v) {
        if (v == null || v instanceof Boolean) return null;
        if (v instanceof Number n) return n.doubleValue();
        try { String s = String.valueOf(v).trim(); return s.isEmpty() ? null : Double.parseDouble(s); } catch (Exception e) { return null; }
    }
    static boolean truthy(Object v) { return v instanceof Boolean b ? b : v instanceof Number n ? n.doubleValue() != 0 : v != null && Set.of("1", "true", "True").contains(String.valueOf(v)); }
    static boolean dataValida(String s) {
        if (s == null || !s.matches("\\d{4}-\\d{2}-\\d{2}")) return false;
        try { return LocalDate.parse(s, FMT).format(FMT).equals(s); } catch (DateTimeParseException e) { return false; }
    }
    static int idadeEm(String nasc) {
        LocalDate n = LocalDate.parse(nasc, FMT), h = LocalDate.now();
        return h.getYear() - n.getYear() - ((h.getMonthValue() < n.getMonthValue() || (h.getMonthValue() == n.getMonthValue() && h.getDayOfMonth() < n.getDayOfMonth())) ? 1 : 0);
    }
    static boolean cpfValido(String cpf) {
        cpf = onlyDigits(cpf);
        if (cpf.length() != 11 || cpf.chars().distinct().count() == 1) return false;
        for (int t = 9; t < 11; t++) {
            int soma = 0; for (int i = 0; i < t; i++) soma += (cpf.charAt(i) - '0') * ((t + 1) - i);
            int dv = (soma * 10) % 11; if (dv == 10) dv = 0;
            if ((cpf.charAt(t) - '0') != dv) return false;
        }
        return true;
    }

    static String b64(byte[] d) { return Base64.getUrlEncoder().withoutPadding().encodeToString(d); }
    static String jwtEncode(Map<String, Object> payload) throws Exception {
        String h = b64("{\"alg\":\"HS256\",\"typ\":\"JWT\"}".getBytes(StandardCharsets.UTF_8));
        String b = b64(GSON.toJson(payload).getBytes(StandardCharsets.UTF_8));
        Mac mac = Mac.getInstance("HmacSHA256"); mac.init(new SecretKeySpec(SECRET.getBytes(StandardCharsets.UTF_8), "HmacSHA256"));
        return h + "." + b + "." + b64(mac.doFinal((h + "." + b).getBytes(StandardCharsets.UTF_8)));
    }
    static Map<String, Object> jwtDecode(String token) {
        try {
            String[] p = token.split("\\.");
            if (p.length != 3) return null;
            Mac mac = Mac.getInstance("HmacSHA256"); mac.init(new SecretKeySpec(SECRET.getBytes(StandardCharsets.UTF_8), "HmacSHA256"));
            String exp = b64(mac.doFinal((p[0] + "." + p[1]).getBytes(StandardCharsets.UTF_8)));
            if (!MessageDigest.isEqual(exp.getBytes(StandardCharsets.UTF_8), p[2].getBytes(StandardCharsets.UTF_8))) return null;
            Map<String, Object> m = GSON.fromJson(new String(Base64.getUrlDecoder().decode(p[1]), StandardCharsets.UTF_8), new TypeToken<Map<String, Object>>() { }.getType());
            double expTs = ((Number) m.get("exp")).doubleValue();
            if (expTs < System.currentTimeMillis() / 1000) return null;
            return m;
        } catch (Exception e) { return null; }
    }
    static boolean pbkdf2Check(String senha, String stored) {
        try {
            String[] p = stored.split("\\$");
            if (p.length != 4 || !p[0].equals("pbkdf2_sha256")) return false;
            byte[] salt = hexToBytes(p[2]);
            PBEKeySpec spec = new PBEKeySpec(senha.toCharArray(), salt, Integer.parseInt(p[1]), 256);
            byte[] dk = SecretKeyFactory.getInstance("PBKDF2WithHmacSHA256").generateSecret(spec).getEncoded();
            return MessageDigest.isEqual(bytesToHex(dk).getBytes(StandardCharsets.US_ASCII), p[3].getBytes(StandardCharsets.US_ASCII));
        } catch (Exception e) { return false; }
    }
    static byte[] hexToBytes(String s) { byte[] b = new byte[s.length() / 2]; for (int i = 0; i < b.length; i++) b[i] = (byte) Integer.parseInt(s.substring(2 * i, 2 * i + 2), 16); return b; }
    static String bytesToHex(byte[] b) { StringBuilder sb = new StringBuilder(); for (byte x : b) sb.append(String.format("%02x", x)); return sb.toString(); }

    static Map<String, Object> mapFunc(Map<String, Object> r) {
        for (String k : List.of("id", "departamento_id", "cargo_id", "idade", "total_dependentes")) if (r.get(k) instanceof Number n) r.put(k, n.intValue());
        if (r.get("salario") instanceof Number n) r.put("salario", n.doubleValue());
        return r;
    }
    static Map<String, Object> mapDep(Map<String, Object> r) {
        for (String k : List.of("id", "funcionario_id", "deficiente", "estudante")) if (r.get(k) instanceof Number n) r.put(k, n.intValue());
        r.put("idade", idadeEm((String) r.get("data_nascimento")));
        return r;
    }
    @SuppressWarnings("unchecked")
    static Map<String, Object> buscarFuncionario(int id, boolean comDeps) {
        Map<String, Object> f = one("SELECT * FROM vw_funcionarios_completo WHERE id = ?", id);
        if (f == null) return null;
        mapFunc(f);
        if (comDeps) {
            List<Map<String, Object>> deps = new ArrayList<>();
            for (Map<String, Object> d : query("SELECT * FROM dependentes WHERE funcionario_id = ? ORDER BY data_nascimento, nome", id)) deps.add(mapDep(d));
            f.put("dependentes", deps);
        }
        return f;
    }

    static Object[] validarFuncionario(Map<String, Object> in, Integer ignorarId) {
        Map<String, String> erros = new LinkedHashMap<>();
        String nome = strOrNull(in.get("nome"), 160);
        if (nome == null || nome.length() < 3) erros.put("nome", "Informe o nome completo (mínimo 3 caracteres).");
        String cpf = onlyDigits(in.get("cpf"));
        if (cpf.length() != 11 || !cpfValido(cpf)) erros.put("cpf", "CPF inválido.");
        String nasc = in.get("data_nascimento") instanceof String s ? s : null;
        if (!dataValida(nasc)) erros.put("data_nascimento", "Data de nascimento inválida (use AAAA-MM-DD).");
        else if (nasc.compareTo(hoje()) > 0) erros.put("data_nascimento", "A data de nascimento não pode estar no futuro.");
        else { int idade = idadeEm(nasc); if (idade < 16 || idade > 100) erros.put("data_nascimento", "Idade deve estar entre 16 e 100 anos (calculada: " + idade + ")."); }
        String email = (strOrNull(in.get("email"), 160) == null ? "" : strOrNull(in.get("email"), 160).toLowerCase());
        if (!email.matches("^[^\\s@]+@[^\\s@]+\\.[^\\s@]+$")) erros.put("email", "E-mail inválido.");
        Integer depto = toInt(in.get("departamento_id")); if (depto != null && depto <= 0) depto = null;
        if (depto == null) erros.put("departamento_id", "Selecione o departamento.");
        else if (one("SELECT 1 AS x FROM departamentos WHERE id = ?", depto) == null) erros.put("departamento_id", "Departamento não encontrado.");
        Integer cargo = toInt(in.get("cargo_id")); if (cargo != null && cargo <= 0) cargo = null;
        if (cargo == null) erros.put("cargo_id", "Selecione o cargo.");
        else {
            Map<String, Object> c = one("SELECT departamento_id FROM cargos WHERE id = ?", cargo);
            if (c == null) erros.put("cargo_id", "Cargo não encontrado.");
            else if (depto != null && ((Number) c.get("departamento_id")).intValue() != depto) erros.put("cargo_id", "O cargo selecionado não pertence ao departamento escolhido.");
        }
        Double salario = toDouble(in.get("salario"));
        if (salario == null || salario < 0) erros.put("salario", "Salário inválido.");
        String admissao = in.get("data_admissao") instanceof String s ? s : null;
        if (!dataValida(admissao)) erros.put("data_admissao", "Data de admissão inválida (use AAAA-MM-DD).");
        else if (admissao.compareTo(hoje()) > 0) erros.put("data_admissao", "A data de admissão não pode estar no futuro.");
        String status = (in.get("status") == null ? "ATIVO" : String.valueOf(in.get("status"))).toUpperCase();
        if (!STATUS.contains(status)) erros.put("status", "Status inválido (ATIVO, FERIAS, AFASTADO ou DESLIGADO).");
        String uf = strOrNull(in.get("uf"), 2);
        if (uf != null) { uf = uf.toUpperCase(); if (!uf.matches("[A-Z]{2}")) erros.put("uf", "UF inválida."); }
        String cep = onlyDigits(strOrNull(in.get("cep"), 20)); if (cep.isEmpty()) cep = null;
        if (cep != null && cep.length() != 8) erros.put("cep", "CEP deve ter 8 dígitos.");
        if (cpf.length() == 11) {
            Map<String, Object> dup = one("SELECT id FROM funcionarios WHERE cpf = ? AND id <> ?", cpf, ignorarId == null ? 0 : ignorarId);
            if (dup != null) erros.put("cpf", "Já existe um funcionário cadastrado com este CPF.");
        }
        if (!email.isEmpty() && one("SELECT id FROM funcionarios WHERE lower(email) = ? AND id <> ?", email, ignorarId == null ? 0 : ignorarId) != null)
            erros.put("email", "Já existe um funcionário cadastrado com este e-mail.");
        Map<String, Object> d = new LinkedHashMap<>();
        d.put("nome", nome); d.put("cpf", cpf); d.put("data_nascimento", nasc); d.put("email", email);
        d.put("telefone", strOrNull(in.get("telefone"), 30)); d.put("celular", strOrNull(in.get("celular"), 30)); d.put("cep", cep);
        d.put("logradouro", strOrNull(in.get("logradouro"), 160)); d.put("numero", strOrNull(in.get("numero"), 20)); d.put("complemento", strOrNull(in.get("complemento"), 80));
        d.put("bairro", strOrNull(in.get("bairro"), 80)); d.put("cidade", strOrNull(in.get("cidade"), 80)); d.put("uf", uf);
        d.put("departamento_id", depto == null ? 0 : depto); d.put("cargo_id", cargo == null ? 0 : cargo);
        d.put("salario", Math.round((salario == null ? 0 : salario) * 100.0) / 100.0); d.put("data_admissao", admissao);
        d.put("status", status); d.put("observacoes", strOrNull(in.get("observacoes"), 1000));
        return new Object[]{d, erros};
    }
    static int inserirFuncionario(Map<String, Object> d) {
        int id = insert("INSERT INTO funcionarios(matricula, nome, cpf, data_nascimento, email, telefone, celular, cep, logradouro, numero, complemento, bairro, cidade, uf, departamento_id, cargo_id, salario, data_admissao, data_demissao, status, observacoes) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)",
                "TMP-" + java.util.UUID.randomUUID().toString().replace("-", "").substring(0, 12), d.get("nome"), d.get("cpf"), d.get("data_nascimento"), d.get("email"), d.get("telefone"), d.get("celular"), d.get("cep"),
                d.get("logradouro"), d.get("numero"), d.get("complemento"), d.get("bairro"), d.get("cidade"), d.get("uf"), d.get("departamento_id"), d.get("cargo_id"), d.get("salario"), d.get("data_admissao"),
                "DESLIGADO".equals(d.get("status")) ? hoje() : null, d.get("status"), d.get("observacoes"));
        exec("UPDATE funcionarios SET matricula = ? WHERE id = ?", String.format("F%05d", id), id);
        return id;
    }
    static Object[] validarDependente(Map<String, Object> in, Integer ignorarId) {
        Map<String, String> erros = new LinkedHashMap<>();
        String nome = strOrNull(in.get("nome"), 160);
        if (nome == null || nome.length() < 2) erros.put("nome", "Informe o nome do dependente.");
        String nasc = in.get("data_nascimento") instanceof String s ? s : null;
        if (!dataValida(nasc)) erros.put("data_nascimento", "Data de nascimento inválida (use AAAA-MM-DD).");
        else if (nasc.compareTo(hoje()) > 0) erros.put("data_nascimento", "A data de nascimento não pode estar no futuro.");
        else if (idadeEm(nasc) > 110) erros.put("data_nascimento", "Data de nascimento improvável (mais de 110 anos).");
        String parentesco = in.get("parentesco") == null ? "" : String.valueOf(in.get("parentesco")).toUpperCase();
        if (!PARENTESCOS.contains(parentesco)) erros.put("parentesco", "Parentesco inválido.");
        String cpf = onlyDigits(in.get("cpf")); if (cpf.isEmpty()) cpf = null;
        if (cpf != null) {
            if (!cpfValido(cpf)) erros.put("cpf", "CPF do dependente inválido.");
            else if (one("SELECT id FROM dependentes WHERE cpf = ? AND id <> ?", cpf, ignorarId == null ? 0 : ignorarId) != null) erros.put("cpf", "Já existe um dependente cadastrado com este CPF.");
        }
        Map<String, Object> d = new LinkedHashMap<>();
        d.put("nome", nome); d.put("data_nascimento", nasc); d.put("parentesco", parentesco); d.put("cpf", cpf);
        d.put("deficiente", truthy(in.get("deficiente")) ? 1 : 0); d.put("estudante", truthy(in.get("estudante")) ? 1 : 0);
        return new Object[]{d, erros};
    }

    // ------------------------------ HTTP ------------------------------
    static void send(HttpExchange ex, int status, Object body) throws IOException {
        byte[] data = GSON.toJson(body).getBytes(StandardCharsets.UTF_8);
        ex.getResponseHeaders().set("Content-Type", "application/json; charset=utf-8");
        ex.getResponseHeaders().set("Access-Control-Allow-Origin", "*");
        ex.getResponseHeaders().set("Access-Control-Allow-Headers", "Content-Type, Authorization, X-Requested-With");
        ex.getResponseHeaders().set("Access-Control-Allow-Methods", "GET, POST, PUT, PATCH, DELETE, OPTIONS");
        ex.sendResponseHeaders(status, data.length);
        ex.getResponseBody().write(data);
        ex.close();
    }

    @SuppressWarnings("unchecked")
    static Map<String, Object> body(HttpExchange ex) throws IOException {
        String raw = new String(ex.getRequestBody().readAllBytes(), StandardCharsets.UTF_8).trim();
        if (raw.isEmpty()) return new LinkedHashMap<>();
        try {
            Object o = GSON.fromJson(raw, Object.class);
            if (!(o instanceof Map)) throw new ApiEx(400, "JSON inválido no corpo da requisição.");
            return (Map<String, Object>) o;
        } catch (ApiEx e) { throw e; } catch (Exception e) { throw new ApiEx(400, "JSON inválido no corpo da requisição."); }
    }

    static Map<String, Object> auth(HttpExchange ex, Set<String> roles) {
        String hd = ex.getRequestHeaders().getFirst("Authorization");
        if (hd == null || !hd.matches("(?i)^Bearer\\s+.+$")) throw new ApiEx(401, "Token de autenticação ausente.");
        Map<String, Object> p = jwtDecode(hd.replaceFirst("(?i)^Bearer\\s+", "").trim());
        if (p == null) throw new ApiEx(401, "Token inválido ou expirado.");
        String papel = String.valueOf(p.get("papel"));
        if (roles != null && !roles.isEmpty() && !roles.contains(papel)) throw new ApiEx(403, "Acesso negado para o seu perfil (" + papel + ").");
        return p;
    }

    static Map<String, String> qs(HttpExchange ex) {
        Map<String, String> q = new LinkedHashMap<>();
        String raw = ex.getRequestURI().getRawQuery();
        if (raw == null) return q;
        for (String pair : raw.split("&")) {
            if (pair.isEmpty()) continue;
            String[] kv = pair.split("=", 2);
            q.put(java.net.URLDecoder.decode(kv[0], StandardCharsets.UTF_8), kv.length > 1 ? java.net.URLDecoder.decode(kv[1], StandardCharsets.UTF_8) : "");
        }
        return q;
    }
    static String q(Map<String, String> q, String k, String def) { String v = q.get(k); return v == null || v.isEmpty() ? def : v; }

    public static void main(String[] args) throws Exception {
        HttpServer server = HttpServer.create(new InetSocketAddress("127.0.0.1", PORT), 0);
        server.setExecutor(Executors.newFixedThreadPool(8));
        server.createContext("/", Api::handle);
        server.start();
        System.out.println("[java] funcionarios-lab API on http://127.0.0.1:" + PORT + "/api/v1  db=" + DB_PATH);
    }

    static void handle(HttpExchange ex) throws IOException {
        String method = ex.getRequestMethod().toUpperCase();
        String path = ex.getRequestURI().getPath();
        if (path.length() > 1 && path.endsWith("/")) path = path.substring(0, path.length() - 1);
        try {
            if (method.equals("OPTIONS")) {
                ex.getResponseHeaders().set("Access-Control-Allow-Origin", "*");
                ex.getResponseHeaders().set("Access-Control-Allow-Headers", "Content-Type, Authorization, X-Requested-With");
                ex.getResponseHeaders().set("Access-Control-Allow-Methods", "GET, POST, PUT, PATCH, DELETE, OPTIONS");
                ex.sendResponseHeaders(204, -1); ex.close(); return;
            }
            if (!path.startsWith("/api/v1")) throw new ApiEx(404, "Rota não encontrada: " + method + " " + path);
            String p = path.substring("/api/v1".length());
            route(ex, method, p);
        } catch (ApiEx e) {
            Map<String, Object> out = new LinkedHashMap<>(); out.put("erro", e.getMessage()); out.putAll(e.extra);
            send(ex, e.status, out);
        } catch (Exception e) {
            e.printStackTrace();
            send(ex, 500, Map.of("erro", "Erro interno: " + e.getMessage()));
        }
    }

    @SuppressWarnings("unchecked")
    static void route(HttpExchange ex, String m, String p) throws Exception {
        // ---------- públicas ----------
        if (m.equals("GET") && p.equals("/health")) {
            one("SELECT 1 AS x");
            Map<String, Object> r = new LinkedHashMap<>();
            r.put("status", "ok"); r.put("stack", STACK); r.put("versao", "1.0"); r.put("banco", "sqlite"); r.put("hora", java.time.OffsetDateTime.now().toString());
            send(ex, 200, r); return;
        }
        if (m.equals("POST") && p.equals("/auth/login")) {
            Map<String, Object> in = body(ex);
            String email = in.get("email") == null ? "" : String.valueOf(in.get("email")).trim().toLowerCase();
            String senha = in.get("senha") == null ? "" : String.valueOf(in.get("senha"));
            Map<String, Object> u = one("SELECT * FROM usuarios WHERE lower(email) = ? AND ativo = 1", email);
            if (u == null || !pbkdf2Check(senha, (String) u.get("senha_hash"))) throw new ApiEx(401, "Credenciais inválidas.");
            long now = System.currentTimeMillis() / 1000;
            Map<String, Object> pl = new LinkedHashMap<>();
            pl.put("sub", ((Number) u.get("id")).intValue()); pl.put("nome", u.get("nome")); pl.put("email", u.get("email")); pl.put("papel", u.get("papel"));
            pl.put("iat", now); pl.put("exp", now + 7200); pl.put("stack", STACK);
            Map<String, Object> usr = new LinkedHashMap<>();
            usr.put("id", ((Number) u.get("id")).intValue()); usr.put("nome", u.get("nome")); usr.put("email", u.get("email")); usr.put("papel", u.get("papel"));
            Map<String, Object> r = new LinkedHashMap<>(); r.put("token", jwtEncode(pl)); r.put("usuario", usr);
            send(ex, 200, r); return;
        }

        // ---------- autenticadas ----------
        Map<String, Object> user = auth(ex, null);
        if (m.equals("GET") && p.equals("/auth/me")) {
            Map<String, Object> usr = new LinkedHashMap<>();
            usr.put("id", ((Number) user.get("sub")).intValue()); usr.put("nome", user.get("nome")); usr.put("email", user.get("email")); usr.put("papel", user.get("papel"));
            send(ex, 200, Map.of("usuario", usr)); return;
        }
        if (m.equals("GET") && p.equals("/departamentos")) {
            List<Map<String, Object>> rows = query("SELECT d.id, d.nome, d.sigla, d.centro_custo, d.ativo, (SELECT COUNT(*) FROM funcionarios f WHERE f.departamento_id = d.id AND f.excluido_em IS NULL) AS total_funcionarios FROM departamentos d ORDER BY d.nome");
            for (Map<String, Object> r : rows) { r.put("id", ((Number) r.get("id")).intValue()); r.put("ativo", ((Number) r.get("ativo")).intValue()); r.put("total_funcionarios", ((Number) r.get("total_funcionarios")).intValue()); }
            send(ex, 200, Map.of("dados", rows)); return;
        }
        if (m.equals("GET") && p.equals("/cargos")) {
            Map<String, String> q = qs(ex);
            String sql = "SELECT c.id, c.titulo, c.nivel, c.salario_base_min, c.salario_base_max, c.departamento_id, d.nome AS departamento_nome FROM cargos c JOIN departamentos d ON d.id = c.departamento_id";
            List<Map<String, Object>> rows;
            if (!q.getOrDefault("departamento_id", "").isEmpty()) { sql += " WHERE c.departamento_id = ?"; rows = query(sql + " ORDER BY d.nome, c.titulo", Integer.parseInt(q.get("departamento_id"))); }
            else rows = query(sql + " ORDER BY d.nome, c.titulo");
            for (Map<String, Object> r : rows) {
                r.put("id", ((Number) r.get("id")).intValue()); r.put("departamento_id", ((Number) r.get("departamento_id")).intValue());
                r.put("salario_base_min", ((Number) r.get("salario_base_min")).doubleValue());
                if (r.get("salario_base_max") instanceof Number n) r.put("salario_base_max", n.doubleValue());
            }
            send(ex, 200, Map.of("dados", rows)); return;
        }
        if (m.equals("GET") && p.equals("/funcionarios")) {
            Map<String, String> q = qs(ex);
            List<String> where = new ArrayList<>(); List<Object> params = new ArrayList<>();
            where.add("1".equals(q.getOrDefault("excluidos", "0")) ? "v.excluido_em IS NOT NULL" : "v.excluido_em IS NULL");
            String busca = q.getOrDefault("busca", "").trim();
            if (!busca.isEmpty()) {
                String like = "%" + busca + "%"; String dig = onlyDigits(busca);
                where.add("(v.nome LIKE ? OR v.email LIKE ? OR v.matricula LIKE ? OR REPLACE(REPLACE(REPLACE(v.cpf,'.',''),'-',''),' ','') LIKE ?)");
                params.add(like); params.add(like); params.add(like); params.add("%" + (dig.isEmpty() ? busca : dig) + "%");
            }
            if (!q.getOrDefault("departamento_id", "").isEmpty()) { where.add("v.departamento_id = ?"); params.add(Integer.parseInt(q.get("departamento_id"))); }
            if (!q.getOrDefault("cargo_id", "").isEmpty()) { where.add("v.cargo_id = ?"); params.add(Integer.parseInt(q.get("cargo_id"))); }
            if (!q.getOrDefault("status", "").isEmpty()) { where.add("v.status = ?"); params.add(q.get("status").toUpperCase()); }
            if (!q.getOrDefault("idade_min", "").isEmpty()) { where.add("v.idade >= ?"); params.add(Integer.parseInt(q.get("idade_min"))); }
            if (!q.getOrDefault("idade_max", "").isEmpty()) { where.add("v.idade <= ?"); params.add(Integer.parseInt(q.get("idade_max"))); }
            String whereSql = "WHERE " + String.join(" AND ", where);
            Map<String, String> ordemMap = Map.ofEntries(Map.entry("nome", "v.nome"), Map.entry("data_nascimento", "v.data_nascimento"), Map.entry("idade", "v.idade"), Map.entry("salario", "v.salario"), Map.entry("data_admissao", "v.data_admissao"), Map.entry("status", "v.status"), Map.entry("id", "v.id"), Map.entry("matricula", "v.matricula"));
            String ordenar = ordemMap.getOrDefault(q.getOrDefault("ordenar", "nome"), "v.nome");
            String ordem = "desc".equalsIgnoreCase(q.getOrDefault("ordem", "asc")) ? "DESC" : "ASC";
            Integer pp = toInt(q.get("por_pagina")); int porPagina = Math.max(1, Math.min(100, pp == null ? 10 : pp));
            Integer pg = toInt(q.get("pagina")); int pagina = Math.max(1, pg == null ? 1 : pg);
            int total = ((Number) one("SELECT COUNT(*) AS n FROM vw_funcionarios_completo v " + whereSql, params.toArray()).get("n")).intValue();
            List<Object> lp = new ArrayList<>(params); lp.add(porPagina); lp.add((pagina - 1) * porPagina);
            List<Map<String, Object>> rows = query("SELECT v.* FROM vw_funcionarios_completo v " + whereSql + " ORDER BY " + ordenar + " " + ordem + ", v.id ASC LIMIT ? OFFSET ?", lp.toArray());
            for (Map<String, Object> r : rows) mapFunc(r);
            Map<String, Object> pag = new LinkedHashMap<>();
            pag.put("pagina", pagina); pag.put("por_pagina", porPagina); pag.put("total", total); pag.put("total_paginas", (int) Math.ceil(total / (double) porPagina));
            Map<String, Object> out = new LinkedHashMap<>(); out.put("dados", rows); out.put("paginacao", pag);
            send(ex, 200, out); return;
        }
        if (m.equals("POST") && p.equals("/funcionarios")) {
            auth(ex, WRITE);
            Object[] v = validarFuncionario(body(ex), null);
            Map<String, String> erros = (Map<String, String>) v[1];
            if (!erros.isEmpty()) throw bad(erros);
            int id = inserirFuncionario((Map<String, Object>) v[0]);
            Map<String, Object> out = new LinkedHashMap<>(); out.put("funcionario", buscarFuncionario(id, true)); out.put("mensagem", "Funcionário cadastrado com sucesso.");
            send(ex, 201, out); return;
        }
        var mf = java.util.regex.Pattern.compile("^/funcionarios/(\\d+)$").matcher(p);
        if (mf.matches() && (m.equals("GET") || m.equals("PUT") || m.equals("PATCH") || m.equals("DELETE"))) {
            int id = Integer.parseInt(mf.group(1));
            if (m.equals("GET")) {
                Map<String, Object> f = buscarFuncionario(id, true);
                if (f == null) throw new ApiEx(404, "Funcionário não encontrado.");
                send(ex, 200, Map.of("funcionario", f)); return;
            }
            auth(ex, WRITE);
            Map<String, Object> atual = one("SELECT * FROM funcionarios WHERE id = ?", id);
            if (m.equals("PUT") || m.equals("PATCH")) {
                if (atual == null) throw new ApiEx(404, "Funcionário não encontrado.");
                if (atual.get("excluido_em") != null) throw new ApiEx(409, "Funcionário está na lixeira. Restaure antes de editar.");
                Object[] v = validarFuncionario(body(ex), id);
                Map<String, String> erros = (Map<String, String>) v[1];
                if (!erros.isEmpty()) throw bad(erros);
                Map<String, Object> d = (Map<String, Object>) v[0];
                Object demissao = "DESLIGADO".equals(d.get("status")) ? (atual.get("data_demissao") != null ? atual.get("data_demissao") : hoje()) : null;
                exec("UPDATE funcionarios SET nome=?, cpf=?, data_nascimento=?, email=?, telefone=?, celular=?, cep=?, logradouro=?, numero=?, complemento=?, bairro=?, cidade=?, uf=?, departamento_id=?, cargo_id=?, salario=?, data_admissao=?, data_demissao=?, status=?, observacoes=?, atualizado_em=datetime('now','localtime') WHERE id=?",
                        d.get("nome"), d.get("cpf"), d.get("data_nascimento"), d.get("email"), d.get("telefone"), d.get("celular"), d.get("cep"), d.get("logradouro"), d.get("numero"), d.get("complemento"), d.get("bairro"), d.get("cidade"), d.get("uf"), d.get("departamento_id"), d.get("cargo_id"), d.get("salario"), d.get("data_admissao"), demissao, d.get("status"), d.get("observacoes"), id);
                Map<String, Object> out = new LinkedHashMap<>(); out.put("funcionario", buscarFuncionario(id, true)); out.put("mensagem", "Funcionário atualizado com sucesso.");
                send(ex, 200, out); return;
            }
            // DELETE
            if (atual == null || atual.get("excluido_em") != null) throw new ApiEx(404, "Funcionário não encontrado.");
            int n = ((Number) one("SELECT COUNT(*) AS n FROM dependentes WHERE funcionario_id = ?", id).get("n")).intValue();
            if (n > 0) throw new ApiEx(409, "Não é possível excluir: o funcionário possui " + n + " dependente(s) cadastrado(s). Remova os dependentes antes.", Map.of("dependentes", n));
            exec("UPDATE funcionarios SET excluido_em = datetime('now','localtime'), atualizado_em = datetime('now','localtime') WHERE id = ?", id);
            Map<String, Object> out = new LinkedHashMap<>(); out.put("mensagem", "Funcionário enviado para a lixeira (soft delete)."); out.put("id", id);
            send(ex, 200, out); return;
        }
        var mr = java.util.regex.Pattern.compile("^/funcionarios/(\\d+)/restaurar$").matcher(p);
        if (mr.matches() && m.equals("POST")) {
            auth(ex, WRITE); int id = Integer.parseInt(mr.group(1));
            if (one("SELECT id FROM funcionarios WHERE id = ?", id) == null) throw new ApiEx(404, "Funcionário não encontrado.");
            exec("UPDATE funcionarios SET excluido_em = NULL, atualizado_em = datetime('now','localtime') WHERE id = ?", id);
            Map<String, Object> out = new LinkedHashMap<>(); out.put("mensagem", "Funcionário restaurado com sucesso."); out.put("funcionario", buscarFuncionario(id, true));
            send(ex, 200, out); return;
        }
        var md = java.util.regex.Pattern.compile("^/funcionarios/(\\d+)/dependentes$").matcher(p);
        if (md.matches() && (m.equals("GET") || m.equals("POST"))) {
            int fid = Integer.parseInt(md.group(1));
            if (m.equals("GET")) {
                if (buscarFuncionario(fid, false) == null) throw new ApiEx(404, "Funcionário não encontrado.");
                List<Map<String, Object>> deps = new ArrayList<>();
                for (Map<String, Object> d : query("SELECT * FROM dependentes WHERE funcionario_id = ? ORDER BY data_nascimento, nome", fid)) deps.add(mapDep(d));
                send(ex, 200, Map.of("dados", deps)); return;
            }
            auth(ex, WRITE);
            Map<String, Object> f = one("SELECT id, excluido_em FROM funcionarios WHERE id = ?", fid);
            if (f == null) throw new ApiEx(404, "Funcionário não encontrado.");
            if (f.get("excluido_em") != null) throw new ApiEx(409, "Funcionário está na lixeira.");
            Object[] v = validarDependente(body(ex), null);
            Map<String, String> erros = (Map<String, String>) v[1];
            if (!erros.isEmpty()) throw bad(erros);
            Map<String, Object> d = (Map<String, Object>) v[0];
            int did = insert("INSERT INTO dependentes(funcionario_id, nome, data_nascimento, parentesco, cpf, deficiente, estudante) VALUES (?,?,?,?,?,?,?)", fid, d.get("nome"), d.get("data_nascimento"), d.get("parentesco"), d.get("cpf"), d.get("deficiente"), d.get("estudante"));
            Map<String, Object> out = new LinkedHashMap<>(); out.put("dependente", mapDep(one("SELECT * FROM dependentes WHERE id = ?", did))); out.put("mensagem", "Dependente cadastrado com sucesso.");
            send(ex, 201, out); return;
        }
        var mdep = java.util.regex.Pattern.compile("^/dependentes/(\\d+)$").matcher(p);
        if (mdep.matches() && (m.equals("PUT") || m.equals("PATCH") || m.equals("DELETE"))) {
            auth(ex, WRITE); int did = Integer.parseInt(mdep.group(1));
            if (one("SELECT id FROM dependentes WHERE id = ?", did) == null) throw new ApiEx(404, "Dependente não encontrado.");
            if (m.equals("DELETE")) {
                exec("DELETE FROM dependentes WHERE id = ?", did);
                Map<String, Object> out = new LinkedHashMap<>(); out.put("mensagem", "Dependente removido com sucesso."); out.put("id", did);
                send(ex, 200, out); return;
            }
            Object[] v = validarDependente(body(ex), did);
            Map<String, String> erros = (Map<String, String>) v[1];
            if (!erros.isEmpty()) throw bad(erros);
            Map<String, Object> d = (Map<String, Object>) v[0];
            exec("UPDATE dependentes SET nome=?, data_nascimento=?, parentesco=?, cpf=?, deficiente=?, estudante=? WHERE id=?", d.get("nome"), d.get("data_nascimento"), d.get("parentesco"), d.get("cpf"), d.get("deficiente"), d.get("estudante"), did);
            Map<String, Object> out = new LinkedHashMap<>(); out.put("dependente", mapDep(one("SELECT * FROM dependentes WHERE id = ?", did))); out.put("mensagem", "Dependente atualizado com sucesso.");
            send(ex, 200, out); return;
        }
        if (m.equals("GET") && p.equals("/dashboard")) {
            Map<String, Object> t = one("SELECT COUNT(*) AS total_funcionarios, SUM(CASE WHEN status='ATIVO' THEN 1 ELSE 0 END) AS ativos, SUM(CASE WHEN status='FERIAS' THEN 1 ELSE 0 END) AS ferias, SUM(CASE WHEN status='AFASTADO' THEN 1 ELSE 0 END) AS afastados, SUM(CASE WHEN status='DESLIGADO' THEN 1 ELSE 0 END) AS desligados, ROUND(AVG(idade), 1) AS idade_media, ROUND(AVG(salario), 2) AS salario_medio FROM vw_funcionarios_completo WHERE excluido_em IS NULL");
            int dep = ((Number) one("SELECT COUNT(*) AS n FROM dependentes d JOIN funcionarios f ON f.id = d.funcionario_id WHERE f.excluido_em IS NULL").get("n")).intValue();
            int excluidos = ((Number) one("SELECT COUNT(*) AS n FROM funcionarios WHERE excluido_em IS NOT NULL").get("n")).intValue();
            List<Map<String, Object>> aniv = query("SELECT id, nome, dia, departamento_nome, data_nascimento FROM vw_aniversariantes_mes ORDER BY dia");
            for (Map<String, Object> r : aniv) { r.put("id", ((Number) r.get("id")).intValue()); r.put("dia", ((Number) r.get("dia")).intValue()); }
            List<Map<String, Object>> porDepto = query("SELECT departamento_id, departamento, sigla, quantidade, salario_medio FROM vw_headcount_departamento ORDER BY quantidade DESC, departamento");
            for (Map<String, Object> r : porDepto) { r.put("departamento_id", ((Number) r.get("departamento_id")).intValue()); r.put("quantidade", ((Number) r.get("quantidade")).intValue()); if (r.get("salario_medio") instanceof Number n) r.put("salario_medio", n.doubleValue()); }
            List<Map<String, Object>> porCargo = query("SELECT c.titulo AS cargo, COUNT(f.id) AS quantidade FROM cargos c LEFT JOIN funcionarios f ON f.cargo_id = c.id AND f.excluido_em IS NULL GROUP BY c.id, c.titulo ORDER BY quantidade DESC, cargo");
            for (Map<String, Object> r : porCargo) r.put("quantidade", ((Number) r.get("quantidade")).intValue());
            List<Map<String, Object>> porStatus = query("SELECT status, COUNT(*) AS quantidade FROM funcionarios WHERE excluido_em IS NULL GROUP BY status ORDER BY quantidade DESC");
            for (Map<String, Object> r : porStatus) r.put("quantidade", ((Number) r.get("quantidade")).intValue());
            List<Map<String, Object>> porFaixa = query("SELECT faixa, quantidade FROM vw_faixa_etaria ORDER BY faixa");
            for (Map<String, Object> r : porFaixa) r.put("quantidade", ((Number) r.get("quantidade")).intValue());
            List<Map<String, Object>> adm = query("SELECT strftime('%Y-%m', data_admissao) AS mes, COUNT(*) AS quantidade FROM funcionarios WHERE excluido_em IS NULL GROUP BY mes ORDER BY mes");
            for (Map<String, Object> r : adm) r.put("quantidade", ((Number) r.get("quantidade")).intValue());
            if (adm.size() > 12) adm = new ArrayList<>(adm.subList(adm.size() - 12, adm.size()));
            Map<String, Object> out = new LinkedHashMap<>();
            out.put("total_funcionarios", ((Number) t.get("total_funcionarios")).intValue()); out.put("ativos", ((Number) t.get("ativos")).intValue());
            out.put("ferias", ((Number) t.get("ferias")).intValue()); out.put("afastados", ((Number) t.get("afastados")).intValue());
            out.put("desligados", ((Number) t.get("desligados")).intValue()); out.put("excluidos", excluidos); out.put("total_dependentes", dep);
            out.put("idade_media", t.get("idade_media") == null ? 0.0 : ((Number) t.get("idade_media")).doubleValue());
            out.put("salario_medio", t.get("salario_medio") == null ? 0.0 : ((Number) t.get("salario_medio")).doubleValue());
            out.put("aniversariantes_mes", aniv); out.put("por_departamento", porDepto); out.put("por_cargo", porCargo); out.put("por_status", porStatus); out.put("por_faixa_etaria", porFaixa); out.put("admissoes_por_mes", adm);
            send(ex, 200, out); return;
        }
        if (m.equals("GET") && p.equals("/auditoria")) {
            auth(ex, WRITE);
            Map<String, String> q = qs(ex);
            List<String> where = new ArrayList<>(); List<Object> params = new ArrayList<>();
            if (!q.getOrDefault("tabela", "").isEmpty()) { where.add("tabela = ?"); params.add(q.get("tabela")); }
            if (!q.getOrDefault("registro_id", "").isEmpty()) { where.add("registro_id = ?"); params.add(Integer.parseInt(q.get("registro_id"))); }
            Integer lim = toInt(q.get("limite")); int limite = Math.max(1, Math.min(200, lim == null ? 30 : lim));
            String sql = "SELECT * FROM auditoria " + (where.isEmpty() ? "" : "WHERE " + String.join(" AND ", where)) + " ORDER BY id DESC LIMIT " + limite;
            List<Map<String, Object>> rows = query(sql, params.toArray());
            for (Map<String, Object> r : rows) {
                r.put("id", ((Number) r.get("id")).intValue());
                if (r.get("registro_id") instanceof Number n) r.put("registro_id", n.intValue());
                for (String k : List.of("dados_anteriores", "dados_novos")) {
                    Object v = r.get(k);
                    if (v != null) { try { r.put(k, GSON.fromJson(String.valueOf(v), new TypeToken<Map<String, Object>>() { }.getType())); } catch (Exception e) { r.put(k, null); } }
                }
            }
            send(ex, 200, Map.of("dados", rows)); return;
        }
        throw new ApiEx(404, "Rota não encontrada: " + m + " /api/v1" + p);
    }
}
