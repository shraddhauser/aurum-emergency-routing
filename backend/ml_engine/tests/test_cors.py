"""The ML engine only answers CORS requests from the configured frontend origins."""


def test_allowed_origin_gets_the_cors_header(client, main_module):
    origin = main_module.CORS_ORIGINS[0]   # http://localhost:5173 unless CORS_ORIGINS is set
    res = client.options("/ml/predict", headers={
        "Origin": origin, "Access-Control-Request-Method": "POST"})
    assert res.status_code == 200
    assert res.headers["access-control-allow-origin"] == origin


def test_other_origin_is_refused(client):
    res = client.options("/ml/predict", headers={
        "Origin": "https://evil.example", "Access-Control-Request-Method": "POST"})
    assert res.status_code == 400
    assert "access-control-allow-origin" not in res.headers


def test_no_wildcard(main_module):
    assert "*" not in main_module.CORS_ORIGINS
