"""Looks for a recorder or cameras on the local network, so nobody has to know an IP address."""

from __future__ import annotations

import contextlib
import ipaddress
import re
import socket
import uuid
from concurrent.futures import ThreadPoolExecutor
from dataclasses import dataclass

PORTS = {37777: "dahua", 554: "rtsp", 80: "http"}
# Networks that exist only inside a computer: no phone gets there.
INSIDE = re.compile(r"(lo|docker|br-|veth|virbr|vEthernet|VirtualBox|VMware|utun|tun|tap|tailscale|wg)", re.IGNORECASE)


@dataclass(frozen=True)
class Found:
    host: str
    dahua: bool  # answers on Dahua's own port
    rtsp: bool
    onvif: bool = False


def own_addresses() -> list[str]:
    """This computer's addresses in the local network, the one that leads outside first."""
    found: list[str] = []
    with socket.socket(socket.AF_INET, socket.SOCK_DGRAM) as s, contextlib.suppress(OSError):
        s.connect(("192.0.2.1", 9))  # no packet is sent: this only asks which card would be used
        found.append(s.getsockname()[0])
    with contextlib.suppress(ImportError, OSError):  # a phone's hotspot without internet leads nowhere, and still connects
        import psutil

        up = {name for name, x in psutil.net_if_stats().items() if x.isup}
        found += [a.address for name, list_ in psutil.net_if_addrs().items() for a in list_ if a.family == socket.AF_INET and name in up and not INSIDE.match(name)]
    return [a for a in dict.fromkeys(found) if (ip := ipaddress.ip_address(a)).is_private and not ip.is_loopback and not ip.is_link_local]


def own_networks() -> list[ipaddress.IPv4Network]:
    """The /24 around this computer's address on the network that leads outside."""
    return [ipaddress.IPv4Network(f"{a}/24", strict=False) for a in own_addresses()[:1]]


def _open(host: str, port: int, wait: float) -> bool:
    with socket.socket() as s:
        s.settimeout(wait)
        return s.connect_ex((host, port)) == 0


def scan(networks: list[ipaddress.IPv4Network] | None = None, wait: float = 0.5, ports: dict[int, str] | None = None) -> list[Found]:
    use = ports or PORTS
    hosts = [str(h) for n in (own_networks() if networks is None else networks) if n.is_private and n.num_addresses <= 1024 for h in ([n.network_address] if n.num_addresses == 1 else n.hosts())]
    onvif = _onvif() if networks is None else set()
    pairs = [(h, p) for h in hosts for p in use]
    with ThreadPoolExecutor(128) as pool:
        answers = dict(zip(pairs, pool.map(lambda a: _open(*a, wait), pairs), strict=True))
    kinds = {h: {use[p] for p in use if answers[h, p]} for h in hosts}
    return sorted((Found(h, "dahua" in k, "rtsp" in k, h in onvif) for h, k in kinds.items() if k & {"dahua", "rtsp"} or h in onvif), key=lambda f: (not f.dahua, not f.rtsp, f.host))


def _onvif(wait: float = 1.5) -> set[str]:
    """Every ONVIF camera answers this call (WS-Discovery)."""
    ask = f"""<?xml version="1.0" encoding="UTF-8"?><e:Envelope xmlns:e="http://www.w3.org/2003/05/soap-envelope" xmlns:w="http://schemas.xmlsoap.org/ws/2004/08/addressing" xmlns:d="http://schemas.xmlsoap.org/ws/2005/04/discovery" xmlns:dn="http://www.onvif.org/ver10/network/wsdl"><e:Header><w:MessageID>uuid:{uuid.uuid4()}</w:MessageID><w:To>urn:schemas-xmlsoap-org:ws:2005:04:discovery</w:To><w:Action>http://schemas.xmlsoap.org/ws/2005/04/discovery/Probe</w:Action></e:Header><e:Body><d:Probe><d:Types>dn:NetworkVideoTransmitter</d:Types></d:Probe></e:Body></e:Envelope>"""
    hosts: set[str] = set()
    with socket.socket(socket.AF_INET, socket.SOCK_DGRAM) as s:
        s.settimeout(wait)
        try:
            s.sendto(ask.encode(), ("239.255.255.250", 3702))
            while True:
                data, (host, _) = s.recvfrom(65535)
                if re.search(rb"XAddrs", data):
                    hosts.add(host)
        except OSError:
            return hosts
