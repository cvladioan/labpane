# items/c03-ha.yaml lab4
mkdir -p /opt/answers
rm -f /opt/answers/etcd-facts.txt
cat > /opt/answers/members.txt <<'LIST'
1a4b2c9d3e5f6a71, started, cp1, https://10.0.0.11:2380, https://10.0.0.11:2379, false
2b5c3d0e4f6a7b82, started, cp2, https://10.0.0.12:2380, https://10.0.0.12:2379, false
3c6d4e1f5a7b8c93, started, cp3, https://10.0.0.13:2380, https://10.0.0.13:2379, false
4d7e5f2a6b8c9da4, started, cp4, https://10.0.0.14:2380, https://10.0.0.14:2379, false
5e8f6a3b7c9daeb5, started, cp5, https://10.0.0.15:2380, https://10.0.0.15:2379, false
LIST
cat > /opt/answers/health.txt <<'LIST'
https://10.0.0.11:2379 is healthy: successfully committed proposal: took = 8.1ms
https://10.0.0.12:2379 is healthy: successfully committed proposal: took = 9.4ms
https://10.0.0.13:2379 is unhealthy: failed to commit proposal: context deadline exceeded
https://10.0.0.14:2379 is unhealthy: failed to commit proposal: context deadline exceeded
https://10.0.0.15:2379 is unhealthy: failed to commit proposal: context deadline exceeded
LIST
