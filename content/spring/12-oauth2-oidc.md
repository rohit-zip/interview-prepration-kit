# OAuth2 / OIDC

[Pichhle chapter](#/topic/spring-11) mein humne khud JWT banaya aur verify kiya: ek service jo login bhi karti hai aur token bhi deti hai. Real duniya mein aksar aisa nahi hota. "Login with Google", ek central Keycloak/Okta/Cognito jo 40 microservices ke liye tokens issue karta hai, ek batch job jo bina user ke dusri service call karta hai, ek smart TV jismein keyboard hi nahi: ye sab **OAuth 2.0** aur **OpenID Connect (OIDC)** ke kaam hain. Interview mein yahan bahut confusion dikhta hai: "OAuth authentication hai ya authorization?", "ID token se API call kar sakte hain?", "PKCE kyun?", "implicit flow kyun hata?". Is chapter mein roles, grant types, tokens, OIDC, Spring Boot ko client aur resource server dono banana, Spring Authorization Server, service-to-service auth aur SPA ke liye BFF pattern, sab clear karenge.

## OAuth2 kis problem ko solve karta hai

2007 ke aas-paas apps tumse Gmail ka **password** maangti thi taaki contacts import kar sakein. Matlab third-party app ke paas tumhara poora account: mail padhna, password badalna, sab. Revoke karna ho toh password badlo, aur saari apps toot jaayein.

OAuth2 ka idea: **password kabhi third party ko mat do. Ek limited, revocable, short-lived "valet key" do.** Valet key se gaadi chal jaati hai par dikki nahi khulti. OAuth2 mein woh key **access token** hai, aur "sirf contacts padh sakta hai" wali limit **scope** hai.

Ek line yaad rakho: **OAuth2 delegated authorization ka protocol hai, authentication ka nahi.** Ye batata hai "is app ko user ki taraf se X karne ki permission hai", ye nahi batata "user kaun hai". User identity ke liye OAuth2 ke upar **OIDC** bana. Spec OAuth 2.0 (RFC 6749) hai; best practices RFC 9700 (OAuth 2.0 Security BCP) mein hain, aur **OAuth 2.1** draft in sab ko ek jagah samet raha hai.

## Chaar roles

| Role | Kaun | Example ("Login with Google" se photos print app) |
|---|---|---|
| **Resource owner** | Jiska data hai (aksar user) | Tum |
| **Client** | Woh app jo user ki taraf se data chahti hai | PrintMyPhotos web app |
| **Authorization server (AS)** | User ko authenticate karta hai, consent leta hai, tokens issue karta hai | `accounts.google.com` |
| **Resource server (RS)** | API jiske paas data hai, jo access token verify karta hai | Google Photos API |

Microservices mein mapping aisi hoti hai: Keycloak/Okta/Spring Authorization Server = AS, tumhari Spring Boot APIs = resource servers, React SPA / mobile app / BFF / doosri service = clients.

Clients do type ke hote hain:
- **Confidential client**: secret safe rakh sakta hai (server-side app, backend service). `client_secret` ya private key JWT ya mTLS se khud ko authenticate karta hai.
- **Public client**: secret nahi rakh sakta (SPA ka JS, mobile app ka binary: koi bhi decompile kar le). Iske liye PKCE zaroori hai.

## Grant types aaj (2026)

Grant type = client token kaise haasil karta hai. Purane tutorials chaar grants sikhaate the; aaj ki picture alag hai:

| Grant | Kab | Status |
|---|---|---|
| **Authorization code + PKCE** | Koi bhi user-facing app: web server app, SPA, mobile, desktop | **Default**. OAuth 2.1 isse sab clients ke liye maangta hai |
| **Client credentials** | Machine-to-machine, koi user nahi (batch job, service A → service B) | Recommended |
| **Device authorization grant** (device code) | Input-constrained devices: smart TV, CLI tools (`gh auth login`, `az login`) | Recommended for such devices |
| **Refresh token** | Naya access token bina user ko dobara login karaye | Recommended (public clients ke liye rotation ke saath) |
| **Token exchange** (RFC 8693) | Ek token ke badle doosra (delegation, downscoping) | Advanced, microservices mein useful |
| Implicit | Pehle SPAs ke liye: token seedha URL fragment mein | **Deprecated**: OAuth 2.1 mein hata diya |
| Resource owner password credentials | Client user ka password leke token maange | **Deprecated**: OAuth 2.1 mein hata diya |

### Implicit aur password kyun hate?

- **Implicit**: access token redirect URL ke fragment (`#access_token=...`) mein aata tha. Browser history, `Referer` headers, malicious browser extensions, open redirects: sab jagah leak. Koi refresh token nahi, aur token kis client ko diya gaya ye bind nahi hota. Jab browsers mein CORS aur Web Crypto aa gaye, SPAs bhi auth code + PKCE kar sakti hain, toh implicit ki zaroorat khatam.
- **Password grant**: client user ka password dekhta hai, jo OAuth ka poora point hi tod deta hai. MFA, social login, phishing protection kuch kaam nahi karta. Sirf legacy migration ke liye tha.

::: interview
"OAuth2 ke grant types batao" pe chaar purane naam ratt ke mat bolo. Bolo: "Aaj user-facing apps ke liye authorization code + PKCE, machine-to-machine ke liye client credentials, TV/CLI ke liye device code, aur refresh tokens. Implicit aur password grant security BCP mein deprecated hain aur OAuth 2.1 mein hata diye gaye, kyunki implicit URL mein token leak karta tha aur password grant client ko user ka password dikhata tha."
:::

## Authorization code + PKCE flow

Ye sabse important flow hai, aur interview mein whiteboard pe banwaya jaata hai.

```mermaid
sequenceDiagram
    participant U as "User (browser)"
    participant C as "Client app"
    participant AS as "Authorization server"
    participant RS as "Resource server (API)"
    C->>C: make code_verifier, code_challenge = S256(verifier), state, nonce
    C->>U: 302 to AS /authorize?response_type=code&client_id&redirect_uri&scope&state&code_challenge
    U->>AS: GET /authorize ...
    AS->>U: login page + consent
    U->>AS: credentials, MFA, "Allow"
    AS->>U: 302 to redirect_uri?code=abc&state=xyz
    U->>C: GET /callback?code=abc&state=xyz
    C->>C: check state matches
    C->>AS: POST /token (code, redirect_uri, code_verifier, client auth)
    AS->>AS: S256(code_verifier) == stored code_challenge?
    AS-->>C: access_token, refresh_token, id_token
    C->>RS: GET /api/photos with Authorization Bearer access_token
    RS-->>C: 200 data
```

Step by step:

1. **Client taiyari karta hai**: ek random `code_verifier` (43–128 chars), uska `code_challenge = BASE64URL(SHA256(verifier))`, ek random `state` (CSRF ke liye), OIDC ho toh `nonce`. Verifier client ke paas secret rehta hai (session mein).
2. **Front channel (browser redirect)**: user ko AS ke `/authorize` pe bhejo with `response_type=code`, `client_id`, `redirect_uri`, `scope=openid profile photos.read`, `state`, `code_challenge`, `code_challenge_method=S256`.
3. AS user ko login karata hai (password, MFA, passkey: jo bhi AS ki policy ho; client ko kuch pata nahi chalta), consent leta hai.
4. AS browser ko `redirect_uri?code=...&state=...` pe wapas bhejta hai. **Code** short-lived (kuch seconds se ek minute) aur **single-use** hai, aur akela kisi kaam ka nahi.
5. Client `state` match karta hai (nahi mila toh reject: ye login CSRF se bachata hai).
6. **Back channel**: client seedha AS ke `/token` pe `POST` karta hai with `grant_type=authorization_code`, `code`, `redirect_uri`, **`code_verifier`**, aur confidential client hai toh client authentication.
7. AS check karta hai: code valid, isi client ka, redirect_uri same, aur `S256(code_verifier) == code_challenge`. Sab sahi toh tokens.
8. Client access token se API call karta hai.

### Front channel vs back channel

Ye distinction samajhna zaroori hai. **Front channel** = browser redirects aur URLs: history mein, logs mein, extensions ko dikhta hai, attacker intercept kar sakta hai. **Back channel** = client se AS tak direct HTTPS call. Isiliye design aisa hai ki front channel mein sirf ek bekaar sa `code` jaata hai, aur asli tokens back channel pe. Implicit flow ki galti yahi thi: token front channel mein.

### PKCE kyun?

**PKCE (Proof Key for Code Exchange, RFC 7636)**, "pixie" bolte hain. Problem: authorization code intercept ho sakta hai: mobile pe koi malicious app same custom URL scheme (`myapp://callback`) register kar le, ya logs/`Referer` mein code leak ho jaaye. Public client ke paas secret nahi hai, toh chura hua code koi bhi `/token` pe exchange kar lega.

PKCE ka jawab: **jisne flow shuru kiya, wahi code exchange kar sakta hai.** Client ne `/authorize` pe sirf hash (`code_challenge`) bheja tha; `/token` pe original `code_verifier` dena padta hai. Attacker ke paas code hai par verifier nahi (woh kabhi network pe gaya hi nahi tha jab tak token call na hui), aur SHA-256 ko ulta nahi kar sakte.

Neeche RFC 7636 ke example verifier se challenge banana, aur ek mini authorization server jo verify karta hai:

```java run
import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.security.NoSuchAlgorithmException;
import java.util.Base64;
import java.util.HashMap;
import java.util.Map;

class AuthServer {
    // authorization code -> code_challenge stored at /authorize time
    private final Map<String, String> pending = new HashMap<>();

    void authorize(String code, String codeChallenge, String method) {
        if (!"S256".equals(method)) throw new IllegalArgumentException("only S256 accepted");
        pending.put(code, codeChallenge);
    }

    // /token: the client must prove it holds the verifier behind the stored challenge
    String token(String code, String codeVerifier) {
        String stored = pending.remove(code);              // codes are single-use
        if (stored == null) return "invalid_grant (unknown or reused code)";
        if (!Main.s256(codeVerifier).equals(stored)) return "invalid_grant (PKCE verification failed)";
        return "200 OK -> access_token issued";
    }
}

class Main {
    static String s256(String verifier) {
        try {
            byte[] hash = MessageDigest.getInstance("SHA-256").digest(verifier.getBytes(StandardCharsets.US_ASCII));
            return Base64.getUrlEncoder().withoutPadding().encodeToString(hash);
        } catch (NoSuchAlgorithmException e) {
            throw new IllegalStateException(e);
        }
    }

    static boolean validVerifier(String v) {
        // RFC 7636: 43-128 chars from [A-Z a-z 0-9 - . _ ~]
        return v.length() >= 43 && v.length() <= 128 && v.matches("[A-Za-z0-9\\-._~]+");
    }

    public static void main(String[] args) {
        // Fixed verifier (the RFC 7636 Appendix B example). Real clients use 32 random bytes from SecureRandom.
        String verifier = "dBjftJeZ4CVP-mB92K27uhbUJU1p1r_wW1gFWFOEjXk";
        String challenge = s256(verifier);
        System.out.println("code_verifier  = " + verifier + " (length " + verifier.length()
                + ", valid=" + validVerifier(verifier) + ")");
        System.out.println("code_challenge = " + challenge + " (method S256)");

        AuthServer as = new AuthServer();
        as.authorize("code-123", challenge, "S256");
        System.out.println("attacker with stolen code, guessed verifier: " + as.token("code-123", "attacker-guess-attacker-guess-attacker-guess"));
        System.out.println("real client replays the same code:          " + as.token("code-123", verifier));

        as.authorize("code-456", challenge, "S256");
        System.out.println("real client, fresh code + right verifier:   " + as.token("code-456", verifier));
    }
}
```

```output
code_verifier  = dBjftJeZ4CVP-mB92K27uhbUJU1p1r_wW1gFWFOEjXk (length 43, valid=true)
code_challenge = E9Melhoa2OwvFrEMTJguCHaoeK1t8URWbuGJSstw-cM (method S256)
attacker with stolen code, guessed verifier: invalid_grant (PKCE verification failed)
real client replays the same code:          invalid_grant (unknown or reused code)
real client, fresh code + right verifier:   200 OK -> access_token issued
```

Dhyaan do:

- Output ka challenge `E9Melhoa2OwvFrEMTJguCHaoeK1t8URWbuGJSstw-cM` wahi hai jo RFC 7636 ke Appendix B mein hai: implementation sahi hai, iska test vector se pata chalta hai.
- Real client verifier `SecureRandom` ke 32 random bytes ko Base64URL karke banata hai (43 chars). Fixed verifier sirf demo ke liye.
- Code **single-use** hai: attacker ki galat koshish ke baad code consume ho gaya, toh real client ka replay bhi fail. Real AS aksar ye bhi karta hai ki ek code do baar use ho toh us code se issue hue tokens revoke kar de.
- `plain` method (challenge = verifier) sirf un clients ke liye tha jo SHA-256 nahi kar sakte; aaj sirf `S256` use karo. Spring Authorization Server public clients ke liye PKCE require karta hai.

::: note
PKCE sirf public clients ke liye nahi hai. Security BCP aur OAuth 2.1 confidential clients ke liye bhi PKCE recommend karte hain, kyunki ye "authorization code injection" attacks rokta hai jahan client secret kaam nahi aata. Spring Security ka OAuth2 client public clients ke liye PKCE khud lagata hai, aur confidential clients ke liye bhi PKCE on karne ka option deta hai.
:::

### Client credentials

Koi user nahi, koi browser nahi. Service khud apni identity se token maangti hai:

```text
POST /oauth2/token
Authorization: Basic base64(client_id:client_secret)
Content-Type: application/x-www-form-urlencoded

grant_type=client_credentials&scope=inventory.read
```

Response mein access token (aksar refresh token nahi, kyunki client jab chahe naya maang sakta hai). Token mein `sub` = client id hota hai, user nahi. Use: nightly reconciliation job, `order-service` → `inventory-service` jahan user context zaroori nahi.

### Device authorization grant

Smart TV pe password type karna dard hai. Flow: device AS se `device_code` + chhota `user_code` (jaise `WDJB-MJHT`) + verification URL leta hai, screen pe dikhata hai "phone pe `example.com/device` kholo aur ye code daalo". User phone pe login + consent karta hai. Tab tak device `/token` ko `grant_type=urn:ietf:params:oauth:grant-type:device_code` ke saath poll karta hai (`authorization_pending` milta rehta hai, `slow_down` mile toh interval badhao) jab tak tokens na mil jaayein. GitHub CLI, Azure CLI, YouTube TV sab isi pe hain.

## Tokens: access, refresh, ID

| Token | Kiske liye | Format | Audience | Galat use |
|---|---|---|---|---|
| **Access token** | Resource server (API) | Opaque ya JWT (AS decide karta hai) | API (`aud` = API identifier) | Client ko access token ka andar nahi padhna chahiye: format kabhi bhi badal sakta hai |
| **Refresh token** | Sirf AS (`/token` pe) | Aksar opaque | AS | API ko bhejna; ya public client mein bina rotation ke rakhna |
| **ID token** (OIDC) | Client: "user kaun hai, kab aur kaise login hua" | Hamesha JWT | Client (`aud` = `client_id`) | API call ke liye bearer token ki tarah bhejna |

Sabse common galti: **ID token se API call karna.** ID token client ke liye hai (uska `aud` client id hai), woh API ke liye authorization nahi deta, aur usmein scopes nahi hote. API ko access token chahiye. Ulta bhi galat: access token se "user kaun hai" nikalna client ke liye fragile hai.

Lifetimes typical (AS configure karta hai): access token 5–60 min, ID token minutes (sirf login ke waqt consume hota hai), refresh token hours se weeks, aksar sliding aur rotation ke saath.

## Scopes vs roles vs claims

| | Kya hai | Kaun decide karta hai | Example |
|---|---|---|---|
| **Scope** | Client ko user ki taraf se kya karne ki permission mili | Client maangta hai, user consent deta hai, AS grant karta hai | `photos.read`, `orders.write`, `openid` |
| **Role** | User organisation mein kya hai | Admin / identity system | `ADMIN`, `SUPPORT_AGENT` |
| **Claim** | Token mein koi bhi key-value fact | AS token mein daalta hai | `email`, `tenant_id`, `roles`, `scope` |

Scopes **client ki permission** limit karte hain, user ki nahi. Ek ADMIN user ne agar "print photos" app ko sirf `photos.read` diya, toh woh app admin wala kuch nahi kar sakti, chahe user admin ho. Effective permission = user ke paas jo hai **∩** client ko jo scope mila. Isliye API mein dono check hote hain: `hasAuthority('SCOPE_orders.write')` (client allowed hai?) aur role / ownership (user allowed hai?).

Spring Security resource server default mein `scope` (ya `scp`) claim ko `SCOPE_xxx` authorities bana deta hai. Roles alag claim mein hon (Keycloak `realm_access.roles` jaisi nested jagah rakhta hai) toh custom converter likhna padta hai:

```java nocheck
@Bean
JwtAuthenticationConverter jwtAuthenticationConverter() {
    JwtGrantedAuthoritiesConverter scopes = new JwtGrantedAuthoritiesConverter();   // SCOPE_ authorities
    JwtAuthenticationConverter converter = new JwtAuthenticationConverter();
    converter.setJwtGrantedAuthoritiesConverter(jwt -> {
        Collection<GrantedAuthority> all = new ArrayList<>(scopes.convert(jwt));
        Map<String, Object> realm = jwt.getClaimAsMap("realm_access");             // Keycloak layout
        if (realm != null && realm.get("roles") instanceof List<?> roles) {
            roles.forEach(r -> all.add(new SimpleGrantedAuthority("ROLE_" + r)));
        }
        return all;
    });
    converter.setPrincipalClaimName("preferred_username");
    return converter;
}
```

## OIDC: OAuth2 ke upar identity layer

OAuth2 akela login ke liye use karna risky tha: har provider "user info" alag tareeke se deta tha, aur access token se "user kaun hai" nikalna confused-deputy attacks ka raasta tha. **OpenID Connect (OIDC)** ek standard identity layer hai jo OAuth2 ke auth code flow ke upar baithti hai. Jab `scope` mein `openid` ho, toh flow OIDC ban jaata hai.

OIDC jo add karta hai:

1. **ID token**: ek signed JWT jo client ke liye hai. Important claims:

| Claim | Matlab | Client ko kya check karna hai |
|---|---|---|
| `iss` | Kisne issue kiya | Expected issuer hi ho |
| `sub` | User ka stable, unique id (us issuer ke andar) | User ko isi se identify karo, email se nahi (email badal sakta hai) |
| `aud` | Kis client ke liye | Apna `client_id` ho |
| `exp`, `iat` | Expiry, issue time | Expired nahi |
| `nonce` | Client ka bheja random value | `/authorize` mein bheja wahi wapas aaya (replay se bachav) |
| `auth_time`, `acr`, `amr` | Kab aur kaise login hua (MFA?) | Sensitive actions pe "recent login" check |
| `email`, `name`, `picture` | Profile claims (scopes `email`, `profile` pe) | Optional |

2. **UserInfo endpoint**: access token se `GET /userinfo` → user ke claims JSON mein.
3. **Discovery**: `{issuer}/.well-known/openid-configuration` ek JSON deta hai jismein `authorization_endpoint`, `token_endpoint`, `jwks_uri`, `userinfo_endpoint`, supported scopes/algorithms sab hai. Isi wajah se Spring mein sirf `issuer-uri` dena kaafi hota hai.
4. Standard scopes (`openid`, `profile`, `email`, `address`, `phone`), aur logout specs (RP-initiated, back-channel logout).

::: interview
"OAuth2 aur OIDC mein farak?" → "OAuth2 authorization hai: client ko user ki taraf se API access dena, access token ke through. OIDC uske upar authentication layer hai: `openid` scope se ek ID token (JWT) milta hai jo client ko batata hai user kaun hai, kab aur kaise login hua, plus userinfo endpoint aur discovery. 'Login with Google' OIDC hai; 'is app ko meri Drive padhne do' OAuth2 hai."
:::

## Opaque vs JWT access tokens aur introspection

AS access token do shapes mein de sakta hai:

| | JWT (self-contained) | Opaque (reference token) |
|---|---|---|
| Kaisa dikhta hai | `eyJhbGciOi...` (claims andar) | Random string, jaise `2YotnFZFEjr1zCsicMWpAA` |
| RS kaise validate kare | Local: JWKS public key se signature + claims (RFC 9068 JWT access token profile) | AS ke **introspection endpoint** (RFC 7662) ko poochho: `POST /introspect token=...` → `{"active":true,"sub":...,"scope":...}` |
| Latency | Koi network call nahi (JWKS cached) | Har request pe AS call (RS cache kar sakta hai thodi der) |
| Revocation | Expiry tak valid (ya denylist) | Turant: AS bolega `active: false` |
| Privacy | Claims koi bhi padh sakta hai | Kuch nahi dikhta |
| Size | Bada (header mein KBs tak) | Chhota |

Aam pattern: internal microservices JWT access tokens (tez, scale karta hai), aur jahan instant revocation chahiye ya token third parties ke haath jaata hai wahan opaque + introspection. Ek hybrid bhi chalta hai: **phantom token** pattern, jahan bahar opaque token hai aur API gateway introspect karke andar ki services ko JWT deta hai.

Spring mein opaque token resource server:

```yaml
spring:
  security:
    oauth2:
      resourceserver:
        opaquetoken:
          introspection-uri: https://auth.shop.com/oauth2/introspect
          client-id: orders-api
          client-secret: ${INTROSPECTION_SECRET}
```

```java nocheck
http.oauth2ResourceServer(rs -> rs.opaqueToken(Customizer.withDefaults()));
```

## Spring Boot as OAuth2 client: Login with Google

Dependency `spring-boot-starter-oauth2-client` (Boot 4 ne kuch starters ke naam badle hain, apne version ka exact naam check karo). Phir sirf config:

```yaml
spring:
  security:
    oauth2:
      client:
        registration:
          google:
            client-id: ${GOOGLE_CLIENT_ID}
            client-secret: ${GOOGLE_CLIENT_SECRET}
            scope: openid, profile, email
          github:
            client-id: ${GITHUB_CLIENT_ID}
            client-secret: ${GITHUB_CLIENT_SECRET}
        provider:
          keycloak:                                   # any OIDC provider: just the issuer
            issuer-uri: https://sso.shop.com/realms/shop
```

```java nocheck
@Bean
SecurityFilterChain web(HttpSecurity http) throws Exception {
    http.authorizeHttpRequests(auth -> auth
            .requestMatchers("/", "/error").permitAll()
            .anyRequest().authenticated())
        .oauth2Login(Customizer.withDefaults())       // login page with "Google" / "GitHub" links
        .logout(logout -> logout.logoutSuccessUrl("/"));
    return http.build();
}

@GetMapping("/me")
Map<String, Object> me(@AuthenticationPrincipal OidcUser user) {
    return Map.of("sub", user.getSubject(), "email", user.getEmail(), "name", user.getFullName());
}
```

Andar kya hota hai:

- Google, GitHub, Facebook, Okta ke endpoints Spring ko pehle se pata hain (`CommonOAuth2Provider`); baaki OIDC providers ke liye `issuer-uri` se discovery.
- `/oauth2/authorization/google` pe click → `OAuth2AuthorizationRequestRedirectFilter` `state`, `nonce` (aur public client ho toh PKCE) bana ke session mein rakhta hai aur Google pe redirect karta hai.
- Google `{baseUrl}/login/oauth2/code/google` pe wapas bhejta hai (ye redirect URI Google console mein register karna padta hai) → `OAuth2LoginAuthenticationFilter` code exchange karta hai, ID token verify karta hai (signature, `iss`, `aud`, `exp`, `nonce`), userinfo laata hai, aur `OAuth2AuthenticationToken` with `OidcUser` session mein rakh deta hai.
- Tokens `OAuth2AuthorizedClientService` / `OAuth2AuthorizedClientRepository` mein rehte hain (default: session/in-memory). Downstream API call karni ho toh `OAuth2AuthorizedClientManager` token laata hai aur expire hone pe refresh bhi karta hai.

Login ke baad apne DB mein user banana ho ("first login pe account create") toh custom `OidcUserService` likho, aur user ko `(iss, sub)` pair se identify karo, email se nahi.

Downstream API ko user ka token bhejna, `RestClient` ke saath (Security 6.4+ mein `OAuth2ClientHttpRequestInterceptor` aaya):

```java nocheck
@Bean
RestClient photosClient(RestClient.Builder builder, OAuth2AuthorizedClientManager manager) {
    OAuth2ClientHttpRequestInterceptor oauth = new OAuth2ClientHttpRequestInterceptor(manager);
    return builder.baseUrl("https://photos.shop.com")
        .requestInterceptor(oauth)                   // adds "Authorization: Bearer ..." and refreshes when needed
        .build();
}
```

## Spring Boot as resource server

Ye woh setup hai jo tum sabse zyada likhoge: tumhari API, tokens kisi AS (Keycloak, Okta, Cognito, Entra ID, Spring Authorization Server) se aate hain.

```yaml
spring:
  security:
    oauth2:
      resourceserver:
        jwt:
          issuer-uri: https://sso.shop.com/realms/shop
          audiences: orders-api
```

```java nocheck
@Bean
SecurityFilterChain api(HttpSecurity http) throws Exception {
    http.authorizeHttpRequests(auth -> auth
            .requestMatchers(HttpMethod.GET, "/orders/**").hasAuthority("SCOPE_orders.read")
            .requestMatchers(HttpMethod.POST, "/orders/**").hasAuthority("SCOPE_orders.write")
            .anyRequest().authenticated())
        .oauth2ResourceServer(rs -> rs.jwt(Customizer.withDefaults()))
        .sessionManagement(s -> s.sessionCreationPolicy(SessionCreationPolicy.STATELESS))
        .csrf(csrf -> csrf.disable());
    return http.build();
}
```

`issuer-uri` se Spring:
1. `{issuer}/.well-known/openid-configuration` (ya OAuth AS metadata) se `jwks_uri` dhoondhta hai.
2. JWKS se public keys laata hai aur cache karta hai. Token mein unknown `kid` aaye toh keys refresh karta hai: AS ki key rotation bina restart ke chal jaati hai.
3. Har token pe signature, `exp`/`nbf`, aur **`iss` == configured issuer** check karta hai; `audiences` diya ho toh `aud` bhi.

::: warn
Do production gotchas: (1) `issuer-uri` ka matlab hai Spring ko kabhi na kabhi AS se discovery karni padegi: agar AS down hai ya network policy block karti hai toh startup/first request fail. Saath mein `jwk-set-uri` bhi de do toh discovery ki zaroorat kam ho jaati hai. (2) Issuer string **exact** match hoti hai: trailing slash, `http` vs `https`, ya internal hostname vs public hostname (Keycloak container ke andar `http://keycloak:8080` aur bahar `https://sso.shop.com`) ka farak "invalid issuer" 401 deta hai. Token ke `iss` claim ko decode karke config se match karo.
:::

Ek RS ko multiple issuers (multi-tenant) se tokens lene hon toh `JwtIssuerAuthenticationManagerResolver` hai, jo token ke `iss` dekh ke sahi decoder chunta hai (sirf trusted issuers ki list se).

Testing: `spring-security-test` mein `jwt()` request post-processor hai: `mockMvc.perform(get("/orders").with(jwt().authorities(new SimpleGrantedAuthority("SCOPE_orders.read"))))`. Asli AS ki zaroorat nahi.

## Spring Authorization Server overview

Kabhi apna AS chahiye hota hai (on-prem, full control, custom login rules). **Spring Authorization Server** (SAS) Spring team ka OAuth 2.1 + OIDC 1.0 implementation hai, Spring Security ke upar bana. Ye purane, ab-unsupported `spring-security-oauth2` (jismein `@EnableAuthorizationServer` tha) ki jagah aaya. Docs ke mutabik Spring Security 7 generation ke saath SAS ab Spring Security project ke andar hi maintain hota hai, pehle ye alag project tha. Boot ka `spring-boot-starter-oauth2-authorization-server` starter hai.

Ye endpoints deta hai:

| Endpoint | Kaam |
|---|---|
| `/oauth2/authorize` | Auth code flow ka start (login + consent) |
| `/oauth2/token` | Code, refresh, client credentials, device code, token exchange ke badle tokens |
| `/oauth2/jwks` | Public keys (JWKS) |
| `/oauth2/introspect`, `/oauth2/revoke` | Introspection, revocation |
| `/oauth2/device_authorization` | Device grant |
| `/.well-known/openid-configuration`, `/.well-known/oauth-authorization-server` | Discovery metadata |
| `/userinfo`, `/connect/logout` | OIDC userinfo, logout |

Clients `RegisteredClient` se register hote hain:

```java nocheck
@Bean
RegisteredClientRepository registeredClients(PasswordEncoder encoder) {
    RegisteredClient spa = RegisteredClient.withId(UUID.randomUUID().toString())
        .clientId("shop-bff")
        .clientSecret(encoder.encode("change-me"))
        .clientAuthenticationMethod(ClientAuthenticationMethod.CLIENT_SECRET_BASIC)
        .authorizationGrantType(AuthorizationGrantType.AUTHORIZATION_CODE)
        .authorizationGrantType(AuthorizationGrantType.REFRESH_TOKEN)
        .redirectUri("https://shop.com/login/oauth2/code/shop")
        .scope(OidcScopes.OPENID).scope("orders.read").scope("orders.write")
        .clientSettings(ClientSettings.builder().requireProofKey(true).requireAuthorizationConsent(false).build())
        .tokenSettings(TokenSettings.builder()
            .accessTokenTimeToLive(Duration.ofMinutes(10))
            .reuseRefreshTokens(false)                    // rotate refresh tokens
            .build())
        .build();

    RegisteredClient batch = RegisteredClient.withId(UUID.randomUUID().toString())
        .clientId("reconciliation-job")
        .clientSecret(encoder.encode("another-secret"))
        .authorizationGrantType(AuthorizationGrantType.CLIENT_CREDENTIALS)
        .scope("inventory.read")
        .build();
    return new InMemoryRegisteredClientRepository(spa, batch);   // use the JDBC repository in production
}
```

Production mein: `JdbcRegisteredClientRepository`, `JdbcOAuth2AuthorizationService` (issued tokens / codes store), signing keys ek `JWKSource` se jo KMS/vault se aaye aur rotate ho, aur claims customize karne ke liye `OAuth2TokenCustomizer<JwtEncodingContext>` (roles claim add karna).

**Build vs buy**: AS likhna security-critical kaam hai (MFA, password reset, brute-force protection, account recovery, admin UI, audit). Zyaadatar teams Keycloak (self-hosted, open source) ya managed (Okta/Auth0, AWS Cognito, Microsoft Entra ID, Google Identity Platform) lete hain. SAS tab chuno jab customization ki sach mein zaroorat ho aur team ke paas security expertise ho.

## Service-to-service auth

Microservices mein ek service doosri ko call karti hai. Options:

| Pattern | Kaise | Kab |
|---|---|---|
| **Client credentials** | Har service ka apna client; `order-service` AS se `inventory.read` scope wala token leti hai | Service ki apni identity se call, user context ki zaroorat nahi |
| **Token relay / propagation** | Aaya hua user ka access token aage forward karo | Simple; par downstream ka `aud` bhi accept karna padega, aur token ka blast radius bada |
| **Token exchange** (RFC 8693) | User token AS ko do, badle mein downstream ke liye narrow-scoped, sahi `aud` wala token lo (`act` claim mein calling service) | Zero-trust setups, least privilege |
| **mTLS** | Dono side certificates; service mesh (Istio, Linkerd) SPIFFE identities ke saath khud karta hai | Transport-level identity; aksar tokens ke saath combine |
| Shared API keys / no auth inside VPC | "Andar sab trusted hai" | Avoid: ek compromised pod sab kuch call kar leta hai |

Spring Boot mein client credentials ka config:

```yaml
spring:
  security:
    oauth2:
      client:
        registration:
          inventory:
            provider: shop-sso
            client-id: order-service
            client-secret: ${ORDER_SERVICE_SECRET}
            authorization-grant-type: client_credentials
            scope: inventory.read
        provider:
          shop-sso:
            issuer-uri: https://sso.shop.com/realms/shop
```

Phir `OAuth2ClientHttpRequestInterceptor` ke saath `RestClient` (upar wala pattern) token cache karta hai aur expiry se pehle naya le leta hai. Har request pe naya token maangna AS ko maar dega: tokens cache karo.

::: interview
"Service A service B ko call karti hai, auth kaise?" → "Default: client credentials. A ka apna client id, B ke liye scope, token cached. Agar B ko end user ki identity chahiye (audit, per-user data), toh user token relay karte hain ya better, token exchange se B ke audience ka narrow token lete hain. Network level pe service mesh mTLS. 'VPC ke andar sab trusted' assume nahi karte."
:::

## BFF pattern for SPAs

SPA (React/Next.js) public client hai. Agar woh khud auth code + PKCE kare toh tokens browser JS mein rahenge: XSS hua toh access aur refresh token dono chori. Browsers ne third-party cookies bhi block karni shuru kar di hain, jisse SPA mein "silent refresh" (hidden iframe) toot gaya.

**BFF (Backend for Frontend)** pattern: ek chhota server-side component (Spring Boot app, ya Spring Cloud Gateway) jo **confidential OAuth2 client** hai.

```mermaid
flowchart LR
    B["Browser SPA"] -- "HttpOnly session cookie" --> BFF["BFF (oauth2Login + session)"]
    BFF -- "auth code + PKCE, tokens stay here" --> AS["Authorization server"]
    BFF -- "Bearer access token" --> API["Resource servers"]
```

- Browser ke paas sirf ek `HttpOnly; Secure; SameSite=Lax` **session cookie** hai. Koi token JS mein nahi.
- BFF `oauth2Login` se login karta hai, tokens apne session mein (Redis-backed Spring Session, taaki BFF scale ho) rakhta hai, aur API calls pe access token laga ke forward karta hai (Spring Cloud Gateway ka `TokenRelay` filter yahi karta hai), refresh bhi khud.
- Kyunki ab auth cookie se hai, **CSRF protection wapas on** karni padegi ([spring-11](#/topic/spring-11)).
- Cost: ek aur hop aur stateful session. Faayda: tokens browser se bahar, aur SPA code mein auth logic lagbhag zero. IETF ka "OAuth 2.0 for Browser-Based Applications" draft BFF ko browser apps ke liye sabse secure option maanta hai.

## Common mistakes

| Mistake | Problem | Fix |
|---|---|---|
| `state` check nahi | Login CSRF: attacker apne account se tumhe login karwa de | Spring karta hai; custom client mein zaroor karo |
| Redirect URI wildcard / prefix match | Code attacker ke domain pe redirect | Exact redirect URI registration |
| ID token se API call | Galat audience, scopes nahi | API ke liye access token |
| User ko email se identify karna | Email badalta hai, aur kuch providers unverified email dete hain | `(iss, sub)` pair |
| Access token client mein parse karke decisions | Format AS ka private matter hai | Client ke liye ID token/userinfo |
| `aud` validate nahi | Kisi aur API ka token tumhari API pe chal jaata hai | `audiences` config |
| SPA mein refresh token `localStorage` mein | XSS = lambi chori | BFF, ya kam se kam rotation + short lifetime |
| Har call pe naya client credentials token | AS overload, latency | Token cache till near expiry |
| Implicit / password grant naye code mein | Deprecated, insecure | Auth code + PKCE / client credentials |

## Quick recap

- OAuth2 = delegated **authorization** (access token, scopes). OIDC = uske upar **authentication** (ID token, userinfo, discovery).
- Roles: resource owner, client (confidential / public), authorization server, resource server.
- Grants today: auth code + PKCE (sab user-facing apps), client credentials (M2M), device code (TV/CLI), refresh token. Implicit aur password deprecated, OAuth 2.1 mein hata diye gaye.
- PKCE: client `code_verifier` rakhta hai, `/authorize` pe `S256` hash bhejta hai, `/token` pe verifier deta hai. Chura hua code bekaar.
- Front channel (browser redirects) mein sirf code, tokens back channel pe.
- Access token API ke liye, ID token client ke liye, refresh token sirf AS ke liye.
- Scopes client ki permission limit karte hain; roles user ke. Effective = dono ka intersection. Spring scopes ko `SCOPE_` authorities banata hai.
- JWT access tokens local validate (JWKS); opaque tokens introspection (instant revocation, extra hop).
- Spring Boot: `oauth2Login` (client), `oauth2ResourceServer().jwt()` with `issuer-uri` + `audiences` (RS), `OAuth2ClientHttpRequestInterceptor` for outgoing calls.
- Spring Authorization Server = Spring ka OAuth 2.1/OIDC AS; aksar Keycloak/managed IdP behtar choice.
- Service-to-service: client credentials, token relay/exchange, mTLS. SPAs ke liye BFF: tokens server pe, browser mein HttpOnly cookie + CSRF.

::: card
@q OAuth2 authentication protocol hai ya authorization?
@a Authorization: ye client ko user ki taraf se limited, revocable access (access token + scopes) deta hai, user ki identity nahi batata. Authentication ke liye OIDC hai jo OAuth2 ke upar ID token, userinfo aur discovery add karta hai.
:::

::: card
@q OAuth2 ke chaar roles batao.
@a Resource owner (user jiska data hai), client (app jo access chahti hai), authorization server (login, consent, tokens issue), resource server (API jo access token verify karke data deta hai). Microservices mein Keycloak/Okta AS hota hai aur hamari APIs resource servers.
:::

::: card
@q Confidential aur public client mein kya farak hai?
@a Confidential client secret safe rakh sakta hai (backend server), aur `/token` pe khud ko authenticate karta hai. Public client (SPA, mobile app) secret nahi rakh sakta kyunki code user ke device pe hai; uske liye PKCE zaroori hai.
:::

::: card
@q Aaj kaunse grant types use karne chahiye aur kaunse deprecated hain?
@a User-facing apps ke liye authorization code + PKCE, machine-to-machine ke liye client credentials, TV/CLI ke liye device authorization grant, plus refresh tokens. Implicit aur resource owner password grant Security BCP mein deprecated hain aur OAuth 2.1 mein hata diye gaye.
:::

::: card
@q Implicit grant kyun hataya gaya?
@a Usmein access token redirect URL ke fragment mein browser ko milta tha: history, Referer, extensions, open redirects se leak hota tha, aur token client se bound nahi tha. Ab browsers CORS ke saath auth code + PKCE kar sakte hain, toh implicit ki zaroorat nahi.
:::

::: card
@q Authorization code + PKCE flow short mein batao.
@a Client verifier banata hai aur uska S256 challenge, state ke saath user ko `/authorize` pe bhejta hai. User login + consent karta hai, AS code ke saath redirect karta hai. Client state check karke back channel pe `/token` ko code + verifier bhejta hai. AS hash match karke access, refresh aur (OIDC mein) ID token deta hai.
:::

::: card
@q PKCE kis attack se bachata hai aur kaise?
@a Authorization code interception: malicious app ya leak hua URL code chura le. PKCE mein client `/authorize` pe sirf `SHA256(verifier)` bhejta hai aur `/token` pe original verifier dena padta hai. Attacker ke paas code hai par verifier nahi, aur hash ulta nahi hota, toh code bekaar.
:::

::: card
@q Front channel aur back channel kya hain OAuth2 mein?
@a Front channel = browser redirects aur URLs (history, logs, extensions mein dikh sakte hain). Back channel = client ka AS se direct HTTPS call. Design aisa hai ki front channel mein sirf short-lived single-use code jaaye aur tokens sirf back channel pe milein.
:::

::: card
@q Access token, refresh token aur ID token mein farak?
@a Access token resource server ke liye hai (API call, scopes). Refresh token sirf AS ke liye hai, naya access token lene ke liye. ID token (OIDC) client ke liye ek JWT hai jo batata hai user kaun hai aur kaise login hua; uska `aud` client id hai, isliye usse API call nahi karte.
:::

::: card
@q Scope aur role mein kya farak hai?
@a Scope batata hai client ko user ki taraf se kya karne ki permission mili (user consent se). Role batata hai user khud kya hai organisation mein. Effective permission dono ka intersection hai: admin user ne app ko sirf `photos.read` diya toh app admin wala kaam nahi kar sakti.
:::

::: card
@q OIDC ID token mein client kya-kya validate karta hai?
@a Signature (issuer ki JWKS se), `iss` expected issuer, `aud` apna client id, `exp`, aur `nonce` jo client ne bheja tha wahi wapas aaya. User ko `(iss, sub)` se identify karte hain, email se nahi.
:::

::: card
@q OIDC discovery kya hai aur Spring mein iska fayda?
@a `{issuer}/.well-known/openid-configuration` ek JSON hai jismein authorization, token, userinfo endpoints aur `jwks_uri` hote hain. Isi se Spring ko sirf `issuer-uri` dena padta hai; baaki endpoints aur keys woh khud dhoondh leta hai.
:::

::: card
@q Opaque aur JWT access tokens mein trade-off kya hai?
@a JWT resource server locally JWKS se validate kar leta hai: koi network call nahi, scale karta hai, par expiry tak revoke nahi hota aur claims koi bhi padh sakta hai. Opaque token ke liye har request pe introspection endpoint call (cache ho sakta hai): instant revocation aur privacy, par AS hot path pe aa jaata hai.
:::

::: card
@q Spring Boot ko resource server banane ke liye minimum kya chahiye?
@a Resource server starter, `spring.security.oauth2.resourceserver.jwt.issuer-uri` (aur `audiences`), aur chain mein `oauth2ResourceServer(rs -> rs.jwt(...))`. Spring discovery se JWKS laata hai, keys cache aur rotate karta hai, aur signature, exp, iss, aud check karta hai.
:::

::: card
@q `issuer-uri` set hai phir bhi "invalid issuer" 401 aa raha hai. Kya check karoge?
@a Token ka `iss` claim decode karke config se exact match: trailing slash, http vs https, aur internal vs public hostname (jaise Keycloak container ke andar alag URL). Issuer string exact compare hoti hai.
:::

::: card
@q Spring Boot mein "Login with Google" kaise lagta hai?
@a OAuth2 client starter, `spring.security.oauth2.client.registration.google` mein client id/secret aur `openid, profile, email` scopes, aur chain mein `oauth2Login()`. Spring redirect, state/nonce, code exchange, ID token validation aur `OidcUser` principal sab sambhalta hai. Redirect URI `/login/oauth2/code/google` provider console mein register karte hain.
:::

::: card
@q Service-to-service authentication ke options kya hain?
@a Client credentials (service ki apni identity, scoped token, cached), user token relay, token exchange (RFC 8693) se downstream ke liye narrow-audience token, aur network level pe mTLS (service mesh). "VPC ke andar sab trusted" assume nahi karte.
:::

::: card
@q SPA ke liye BFF pattern kya hai aur kyun?
@a Ek server-side component confidential OAuth2 client banta hai, tokens apne session mein rakhta hai, aur browser ko sirf HttpOnly session cookie deta hai. XSS se tokens chori nahi hote aur third-party cookie restrictions ka asar nahi padta. Cookie auth hai, toh CSRF protection on rakhni padti hai.
:::

::: card
@q Spring Authorization Server kya hai aur kab use karoge?
@a Spring team ka OAuth 2.1 + OIDC authorization server, Spring Security ke upar, purane `spring-security-oauth2` AS ki jagah. Endpoints: authorize, token, jwks, introspect, revoke, discovery, userinfo. Tab use karo jab full customization chahiye; warna Keycloak ya managed IdP (Okta, Cognito, Entra ID) zyaada practical hai.
:::

::: quiz
@q Ek React SPA (koi backend nahi) ke liye kaunsa grant sahi hai?
@options
- Implicit grant, kyunki SPA secret nahi rakh sakta
- Resource owner password grant
- Authorization code + PKCE (ya behtar, BFF pattern)
- Client credentials with secret in JS bundle
@answer 3
@explain Public clients ke liye auth code + PKCE standard hai. Implicit deprecated hai, password grant user ka password client ko dikhata hai, aur JS bundle mein secret public hai. Sabse secure option BFF hai jahan tokens browser tak aate hi nahi.
:::

::: quiz
@q PKCE mein `/authorize` request ke saath kya bheja jaata hai?
@options
- `code_verifier`
- `code_challenge` = BASE64URL(SHA256(code_verifier)) aur method `S256`
- `client_secret`
- Access token
@answer 2
@explain Verifier client ke paas secret rehta hai aur sirf back channel `/token` call mein jaata hai. Front channel mein sirf uska hash (challenge) jaata hai, jise ulta karke verifier nahi nikala ja sakta.
:::

::: quiz
@q Client ne Google se login kiya aur ID token mila. Ab woh hamari `orders-api` ko call karna chahta hai. Kaunsa token bheje?
@options
- ID token, kyunki usmein user ki identity hai
- Access token jiska audience `orders-api` ho
- Refresh token
- `code_verifier`
@answer 2
@explain ID token client ke liye hai (`aud` = client id) aur usmein API permissions (scopes) nahi hote. API ko access token chahiye jo uske audience ke liye bana ho.
:::

::: quiz
@q Ek user ADMIN hai. Usne "report-viewer" app ko sirf `reports.read` scope diya. App `DELETE /reports/7` call karti hai jiske liye `reports.write` chahiye. Kya hona chahiye?
@options
- Allow, kyunki user admin hai
- Deny (403), kyunki client ko `reports.write` scope nahi mila
- Allow, scopes sirf UI ke liye hote hain
- 401, token invalid hai
@answer 2
@explain Scopes client ki permission limit karte hain. Effective permission = user ki permission ∩ client ke granted scopes. Token valid hai (401 nahi), par permission nahi, toh 403.
:::

::: quiz
@q Opaque access tokens ka sabse bada fayda JWT access tokens ke muqable kya hai?
@options
- Resource server ko koi network call nahi karni padti
- Instant revocation, kyunki resource server har baar introspection se active status poochta hai
- Token chhota hota hai isliye tez parse hota hai
- Unhe sign karne ki zaroorat nahi
@answer 2
@explain Opaque token ka matlab hai RS ko AS se poochhna padta hai (introspection), toh AS jab chahe `active: false` bol ke turant revoke kar sakta hai. Network call cost hai, fayda nahi.
:::

::: quiz
@q Spring resource server mein `issuer-uri` set karne se kya hota hai?
@options
- Sirf `iss` claim check hota hai, signature nahi
- Spring discovery se `jwks_uri` dhoondhta hai, public keys cache karta hai, aur signature, exp/nbf aur iss validate karta hai
- Spring har request pe token introspect karta hai
- Spring khud tokens issue karne lagta hai
@answer 2
@explain `issuer-uri` se metadata discovery hoti hai, JWKS se keys aati hain (unknown `kid` pe refresh), aur default validators timestamps + issuer check karte hain. Audience ke liye `audiences` alag se set karo.
:::

::: quiz
@q Auth code flow mein `state` parameter kis cheez se bachata hai?
@options
- Code interception
- Login CSRF: attacker ka authorization response victim ke session mein inject karna
- Token expiry
- XSS
@answer 2
@explain Client random `state` session mein rakhta hai aur callback pe match karta hai. Attacker apna code victim ke browser se callback pe bheje toh state match nahi karega. Code interception ke liye PKCE hai.
:::

::: quiz
@q Nightly batch job ko `inventory-service` call karni hai, koi user involved nahi. Best approach?
@options
- Ek admin user ka password job mein rakh ke password grant
- Client credentials grant, job ka apna client id aur limited scope, token cached
- Implicit grant
- Bina auth ke call, kyunki dono VPC ke andar hain
@answer 2
@explain Machine-to-machine ke liye client credentials bana hai. Password grant deprecated hai aur human account share karta hai; "VPC ke andar trusted" zero-trust ke khilaaf hai.
:::

::: quiz
@q BFF pattern mein browser ke paas kya hota hai?
@options
- Access token `localStorage` mein
- Refresh token memory mein
- Sirf ek HttpOnly, Secure, SameSite session cookie; tokens BFF server pe
- ID token cookie mein jise JS padhta hai
@answer 3
@explain BFF confidential client hai aur tokens apne session mein rakhta hai. Browser ke JS ko koi token nahi milta, isliye XSS se token chori nahi hota; cookie auth ki wajah se CSRF protection chahiye.
:::

::: quiz
@q Login ke baad apne DB mein user record banana hai. User ko kis cheez se uniquely identify karna chahiye?
@options
- `email` claim
- `name` claim
- `iss` + `sub` ka pair
- Access token ki value
@answer 3
@explain `sub` issuer ke andar stable aur unique hai; alag issuers mein same `sub` ho sakta hai, isliye pair. Email badal sakta hai, recycle ho sakta hai ya unverified ho sakta hai.
:::
