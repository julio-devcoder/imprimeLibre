#!/usr/bin/env python3
"""
Agente local de Imprime Libre.
- Envía heartbeat saliente HTTPS a AWS API Gateway.
- Reclama trabajos de impresión pagados de forma atómica.
- Descarga el PDF autorizado vía URL prefirmada S3.
- Envía a impresora física (Windows/CUPS) o guarda salida verificada en modo virtual/demo.
"""

import json
import os
import platform
import subprocess
import tempfile
import time
import urllib.error
import urllib.request
from pathlib import Path
from typing import Any, Dict, Optional


def load_dotenv() -> None:
    env_path = Path(__file__).resolve().parent.parent / ".env"
    if not env_path.exists():
        return
    for line in env_path.read_text(encoding="utf-8").splitlines():
        line = line.strip()
        if not line or line.startswith("#") or "=" not in line:
            continue
        k, v = line.split("=", 1)
        k, v = k.strip(), v.strip()
        if k and k not in os.environ and v:
            os.environ[k] = v


class PrintAgent:
    def __init__(self) -> None:
        self.api_url = os.environ.get("IMPRIME_LIBRE_API_URL", "").rstrip("/")
        self.station_id = os.environ.get("STATION_ID", "estacion-01")
        self.station_token = os.environ.get("STATION_TOKEN", "")
        self.printer_name = os.environ.get("PRINTER_NAME", "Microsoft Print to PDF")
        self.mode = os.environ.get("PRINT_AGENT_MODE", "spooler").lower()
        self.poll_interval = max(1.0, float(os.environ.get("POLL_INTERVAL_SECONDS", "3")))
        self.heartbeat_interval = max(5.0, float(os.environ.get("HEARTBEAT_INTERVAL_SECONDS", "15")))
        self.output_dir = Path(__file__).resolve().parent / "printed"
        self.output_dir.mkdir(parents=True, exist_ok=True)

    def _api(self, method: str, path: str, payload: Optional[Dict[str, Any]] = None) -> Dict[str, Any]:
        if not self.api_url:
            raise RuntimeError("IMPRIME_LIBRE_API_URL no configurado en .env")
        url = f"{self.api_url}{path}"
        data = json.dumps(payload).encode("utf-8") if payload is not None else None
        headers = {
            "Content-Type": "application/json",
            "X-Station-Token": self.station_token,
            "User-Agent": "ImprimeLibre-Agent/1.0",
        }
        req = urllib.request.Request(url, data=data, headers=headers, method=method)
        with urllib.request.urlopen(req, timeout=15) as resp:
            raw = resp.read().decode("utf-8")
            return json.loads(raw) if raw else {}

    def heartbeat(self) -> None:
        self._api(
            "POST",
            f"/stations/{self.station_id}/heartbeat",
            {
                "name": f"Estación {self.station_id}",
                "printerName": self.printer_name,
                "mode": self.mode,
            },
        )

    def claim_next_job(self) -> Optional[Dict[str, Any]]:
        res = self._api("GET", f"/stations/{self.station_id}/next-job")
        return res.get("job")

    def download_job_pdf(self, job_id: str) -> Path:
        res = self._api("GET", f"/jobs/{job_id}/document")
        download_url = res["downloadUrl"]
        tmp_fd, tmp_path = tempfile.mkstemp(prefix=f"il_{job_id}_", suffix=".pdf")
        os.close(tmp_fd)
        target = Path(tmp_path)
        urllib.request.urlretrieve(download_url, target)
        header = target.read_bytes()[:5]
        if header != b"%PDF-":
            target.unlink(missing_ok=True)
            raise ValueError("El archivo descargado no es un PDF válido")
        return target

    def report_status(self, job_id: str, status: str, detail: str = "") -> None:
        self._api("POST", f"/jobs/{job_id}/status", {"status": status, "detail": detail})

    def dispatch_print(self, pdf_path: Path, job: Dict[str, Any]) -> str:
        job_id = job["jobId"]
        copies = max(1, int(job.get("copies", 1)))
        duplex = bool(job.get("duplex", False))
        sides_label = "Doble cara" if duplex else "Una cara"

        # Modo virtual o impresora PDF (evita diálogo GUI bloqueante en Windows)
        if self.mode == "virtual" or "print to pdf" in self.printer_name.lower():
            dest = self.output_dir / f"{job_id}_order_{job['orderId']}.pdf"
            dest.write_bytes(pdf_path.read_bytes())
            return f"PDF autorizado procesado en estación virtual: {dest.name} ({copies} copias, {sides_label})"

        system = platform.system().lower()
        if system == "linux":
            cmd = ["lp", "-d", self.printer_name, "-n", str(copies)]
            if duplex:
                cmd.extend(["-o", "sides=two-sided-long-edge"])
            cmd.append(str(pdf_path))
            subprocess.run(cmd, check=True, timeout=30)
            return f"Enviado a CUPS ({self.printer_name}, {copies} copias, {sides_label})"

        if system == "windows":
            # En Windows con impresora física real conectada
            for _ in range(copies):
                ps_cmd = (
                    f'Start-Process -FilePath "{pdf_path}" '
                    f'-Verb PrintTo -ArgumentList "{self.printer_name}" -WindowStyle Hidden -Wait'
                )
                subprocess.run(["powershell", "-NoProfile", "-Command", ps_cmd], check=True, timeout=45)
            return f"Enviado a spooler Windows ({self.printer_name}, {copies} copias, {sides_label})"

        raise RuntimeError(f"Sistema operativo no soportado: {system}")

    def run_forever(self) -> None:
        print(f"[Imprime Libre Agent] Estación={self.station_id} | Impresora={self.printer_name} | Modo={self.mode}")
        last_hb = 0.0
        while True:
            try:
                now = time.time()
                if now - last_hb >= self.heartbeat_interval:
                    self.heartbeat()
                    last_hb = now

                job = self.claim_next_job()
                if job:
                    job_id = job["jobId"]
                    print(f"[+] Trabajo reclamado: {job_id} (Orden #{job['orderId']})")
                    self.report_status(job_id, "PRINTING", "Descargando PDF autorizado")
                    pdf_path = None
                    try:
                        pdf_path = self.download_job_pdf(job_id)
                        detail = self.dispatch_print(pdf_path, job)
                        self.report_status(job_id, "COMPLETED", detail)
                        print(f"[✓] {detail}")
                    except Exception as e:
                        self.report_status(job_id, "ERROR", str(e))
                        print(f"[!] Error en trabajo {job_id}: {e}")
                    finally:
                        if pdf_path and pdf_path.exists():
                            pdf_path.unlink(missing_ok=True)
            except urllib.error.URLError as e:
                print(f"[!] Error de red con API: {e}")
            except Exception as e:
                print(f"[!] Error en ciclo del agente: {e}")

            time.sleep(self.poll_interval)


if __name__ == "__main__":
    load_dotenv()
    PrintAgent().run_forever()
