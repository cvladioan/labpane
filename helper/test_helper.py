"""Run: python3 -m unittest discover -s helper"""
import os
import unittest

os.environ.setdefault("LABPANE_LABS_DIR", os.path.join(os.path.dirname(__file__), "..", "labs"))
import labpane_helper as h  # noqa: E402


class AllowList(unittest.TestCase):
    def test_router_show_only(self):
        self.assertEqual(h.allowed_exec("router", ["show ip route"]), ["vtysh", "-c", "show ip route"])
        self.assertEqual(h.allowed_exec("router", ["ping 10.0.12.2"]), ["ping", "-c", "3", "-W", "1", "10.0.12.2"])
        for bad in ["configure terminal", "show ip route; reboot", "write memory", "start-shell", "show $(id)", ""]:
            self.assertIsNone(h.allowed_exec("router", [bad]), bad)

    def test_host_commands(self):
        self.assertEqual(h.allowed_exec("host", ["ping 192.168.30.50"]), ["ping", "-c", "3", "-W", "1", "192.168.30.50"])
        self.assertEqual(h.allowed_exec("host", ["ip route"]), ["ip", "route"])
        for bad in ["sh", "ip route add 0.0.0.0/0 via 1.1.1.1", "ping -f 1.1.1.1", "cat /etc/shadow", "ping x;id"]:
            self.assertIsNone(h.allowed_exec("host", [bad]), bad)

    def test_lab_ids(self):
        self.assertIn("ccna-routing", h.lab_ids())
        meta, topo = h.load_lab("ccna-routing")
        self.assertIn("R1", meta["nodes"])
        for bad in ["../etc", "A", "", "x/y"]:
            with self.assertRaises(Exception):
                h.load_lab(bad)

    def test_container_name(self):
        meta, _ = h.load_lab("ccna-routing")
        self.assertEqual(h.container_name("ccna-routing", "R1", meta), "clab-lp-ccna-routing-R1")
        with self.assertRaises(ValueError):
            h.container_name("ccna-routing", "R9", meta)


if __name__ == "__main__":
    unittest.main()
