# items/c03-extensions.yaml lab11
cat > /etc/crictl.yaml <<'EOF'
runtime-endpoint: unix:///run/containerd/containerd.sock
image-endpoint: unix:///run/containerd/old-images.sock
timeout: 10
EOF
