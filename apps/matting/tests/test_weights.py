import pytest

from matting import weights


def test_tampered_file_is_rejected(tmp_path, monkeypatch):
    target = weights.model_dir(tmp_path)
    target.mkdir(parents=True)
    for name in weights.FILES:
        (target / name).write_bytes(b"tampered")
    monkeypatch.setattr(weights, "_download", lambda *a: pytest.fail("不該重新下載已存在的檔案"))
    with pytest.raises(weights.WeightsError, match="SHA-256"):
        weights.ensure_weights(tmp_path)


def test_matching_hash_passes_and_missing_file_is_downloaded(tmp_path, monkeypatch):
    payloads = {name: name.encode() for name in weights.FILES}
    monkeypatch.setattr(weights, "FILES", {n: weights.hashlib.sha256(p).hexdigest() for n, p in payloads.items()})
    fetched = []

    def fake_download(name, dest):
        fetched.append(name)
        dest.write_bytes(payloads[name])

    monkeypatch.setattr(weights, "_download", fake_download)
    target = weights.ensure_weights(tmp_path)
    assert sorted(fetched) == sorted(payloads)
    assert weights.ensure_weights(tmp_path) == target
    assert len(fetched) == len(payloads)
